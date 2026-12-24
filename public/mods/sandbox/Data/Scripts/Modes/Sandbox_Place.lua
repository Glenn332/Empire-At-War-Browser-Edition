-- Sandbox, the panels "Place units" and "Structures & props": lists of everything the game and its mods have.

Unit_Groups = {
	Space = {
		{ Key = "fighter", Label = "Fighters & Bombers" },
		{ Key = "corvette", Label = "Corvettes" },
		{ Key = "frigate", Label = "Frigates" },
		{ Key = "capital", Label = "Capital Ships" },
		{ Key = "hero", Label = "Heroes" },
	},
	Land = {
		{ Key = "infantry", Label = "Infantry" },
		{ Key = "vehicle", Label = "Vehicles" },
		{ Key = "air", Label = "Air" },
		{ Key = "hero", Label = "Heroes" },
		{ Key = "creature", Label = "Creatures" },
	},
}
Object_Groups = {
	Space = {
		{ Key = "structure", Label = "Stations & Defenses" },
		{ Key = "prop", Label = "Props" },
	},
	Land = {
		{ Key = "structure", Label = "Structures" },
		{ Key = "prop", Label = "Props" },
	},
}

Counts = { 1, 3, 5, 10 }
Last_Era = 7

place_count = 1
unit_era = nil
unit_filter = { Group = "all", Faction = "", Search = "", Singles = false }
object_filter = { Group = "all", Faction = "", Search = "", Singles = false }

function Draw_Units()
	return Draw_Catalogue(unit_filter, Unit_Groups[Battle.Is_Land() and "Land" or "Space"], true)
end

function Draw_Objects()
	local panel = Draw_Catalogue(object_filter, Object_Groups[Battle.Is_Land() and "Land" or "Space"], false)
	Add_Placed(panel)
	return panel
end

function Draw_Catalogue(filter, groups, is_units)
	local panel = {}
	local keys = {}
	for _, group in ipairs(groups) do
		table.insert(keys, group.Key)
	end

	table.insert(panel, { Type = "Row", Team_Chips(), Count_Chips() })
	if is_units then
		table.insert(panel, Era_Choice())
	end

	local factions = { { Text = "All factions", Value = "" } }
	for _, faction in ipairs(Object_Types.Get_Factions({ Groups = keys, Singles = filter.Singles })) do
		table.insert(factions, { Text = faction.Label, Value = faction.Name })
	end
	table.insert(panel, {
		Type = "Row",
		{ Type = "Input", Text = filter.Search, Placeholder = "Search by name", On_Change = function(text)
			filter.Search = text
			Draw()
		end },
		{ Type = "Choice", Options = factions, Value = filter.Faction, Tip = "Faction", On_Change = function(name)
			filter.Faction = name
			Draw()
		end },
	})

	local function pick_group(key)
		filter.Group = key
		Draw()
	end
	local chips = { Type = "Chips", { Type = "Button", Text = "All", Selected = filter.Group == "all", Value = "all", On_Click = pick_group } }
	for _, group in ipairs(groups) do
		table.insert(chips, { Type = "Button", Text = group.Label, Selected = filter.Group == group.Key, Value = group.Key, On_Click = pick_group })
	end
	if is_units and Battle.Is_Land() then
		table.insert(chips, { Type = "Toggle", Text = "Single soldiers", On = filter.Singles, On_Change = function(on)
			filter.Singles = on
			Draw()
		end })
	end
	table.insert(panel, chips)

	table.insert(panel, Type_List(filter, filter.Group == "all" and keys or { filter.Group }, is_units))
	return panel
end

function Type_List(filter, keys, is_units)
	local found = Object_Types.Find({ Groups = keys, Faction = filter.Faction, Search = filter.Search, Singles = filter.Singles })
	local by_name = {}
	local function pick(name)
		if armed and armed.Name == name then
			Battlefield.Stop_Placing()
		else
			Arm(by_name[name], is_units)
		end
	end

	local list = { Type = "List" }
	for _, row in ipairs(found.Types) do
		by_name[row.Name] = row
		table.insert(list, {
			Type = "Item", Icon = row.Icon, Text = row.Label, Tip = row.Name,
			Note = row.Factions ~= "" and row.Name .. " · " .. row.Factions or row.Name,
			Selected = armed ~= nil and armed.Name == row.Name,
			-- what a carrier launches, while the pointer rests on it
			Preview = is_units and { Type = row.Name, Team = place_for, Era = unit_era } or nil,
			On_Click = pick, Value = row.Name,
		})
	end
	if found.Total == 0 then
		table.insert(list, Text("Empty", "Nothing matches."))
	elseif found.Total > table.getn(found.Types) then
		table.insert(list, Text("Empty", (found.Total - table.getn(found.Types)) .. " more — narrow the search"))
	end
	return list
end

function Team_Chips()
	local chips = { Type = "Chips" }
	for _, team in ipairs(Teams_In_Battle()) do
		table.insert(chips, {
			Type = "Button", Text = Team_Name(team), Color = Teams.Get_Color(team), Selected = team == place_for,
			On_Click = Place_For, Value = team,
		})
	end
	return chips
end

function Count_Chips()
	local chips = { Type = "Chips", Tip = "How many to place with each click" }
	for _, count in ipairs(Counts) do
		table.insert(chips, { Type = "Button", Text = "×" .. count, Selected = count == place_count, Value = count, On_Click = function(picked)
			place_count = picked
			if armed then
				Start_Placing()
			end
			Draw()
		end })
	end
	return chips
end

function Era_Choice()
	local options = { { Text = "Unit era: Default", Value = "" } }
	for era = 1, Last_Era do
		table.insert(options, { Text = "Unit era: " .. era, Value = era })
	end
	return {
		Type = "Choice", Options = options, Value = unit_era or "",
		Tip = "Choose an era for the next units you add. Existing units keep their selections.",
		On_Change = function(era)
			unit_era = era ~= "" and era or nil
			Draw()
		end,
	}
end

function Place_For(team)
	place_for = team
	Draw()
end

-- ---- placing -------------------------------------------------------------------------------------------------------

function Arm(row, is_unit)
	armed = { Name = row.Name, Label = row.Label, Group = row.Group, Is_Unit = is_unit }
	Start_Placing()
	Draw()
end

-- One click places and ends it; with Shift held it stays on for the next.
function Start_Placing()
	local placing = armed
	Battlefield.Start_Placing(placing.Name, place_count, function(positions, facing, shift)
		for _, position in ipairs(positions) do
			Battlefield.Spawn(placing.Name, place_for, position, facing, placing.Is_Unit and unit_era or nil, function(object)
				if not object then
					Battle.Message(placing.Label .. " could not be placed")
				elseif open_panel == "objects" or open_panel == "teams" then
					Draw()
				end
			end)
		end
		return shift
	end)
end

-- What was placed from the objects panel, to find, move or remove again.
function Add_Placed(panel)
	local placed = Battlefield.Get_Placed()
	table.insert(panel, Text("Section", "Placed (" .. table.getn(placed) .. ")"))
	local list = { Type = "List", Height = 160 }
	for index, entry in ipairs(placed) do
		table.insert(list, {
			Type = "Entry",
			Plain(entry.Label),
			{ Type = "Button", Text = "Find", Value = index, On_Click = function(i) Battlefield.Look_At(placed[i].Object) end },
			{ Type = "Button", Text = "Move", Value = index, On_Click = function(i) Move_Object(placed[i].Object) end },
			{ Type = "Button", Text = "Remove", Style = "Danger", Value = index, On_Click = function(i) Remove_Object(placed[i].Object) end },
		})
	end
	if table.getn(placed) == 0 then
		table.insert(list, Text("Hint", "Nothing placed yet. Right click any prop or structure on the battlefield to move or remove it."))
	end
	table.insert(panel, list)
end
