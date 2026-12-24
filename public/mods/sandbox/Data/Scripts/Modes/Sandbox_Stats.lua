-- Sandbox, the panel "Stat editor": the game's own XML values, changed for the sandbox only. The game keeps the changes
-- for each game and set of mods, and puts its own values back when the battle ends.

-- The values shown first, when the object has them.
Main_Fields = {
	"Tactical_Health", "Shield_Points", "Shield_Refresh_Rate", "Armor_Type", "Shield_Armor_Type",
	"Max_Speed", "Max_Rate_Of_Turn", "Max_Thrust", "Targeting_Max_Attack_Distance",
	"Projectile_Fire_Recharge_Seconds", "Projectile_Fire_Pulse_Count", "Projectile_Fire_Pulse_Delay_Seconds",
	"Damage", "Damage_Type", "Health", "Fire_Range_Distance", "Fire_Min_Recharge_Seconds", "Fire_Max_Recharge_Seconds",
	"Fire_Pulse_Count", "Fire_Pulse_Delay_Seconds", "Fire_Inaccuracy_Distance", "Energy_Capacity", "Energy_Refresh_Rate",
	"Build_Cost_Credits", "Build_Time_Seconds", "Population_Value", "Space_FOW_Reveal_Range", "Land_FOW_Reveal_Range",
	"Max_Squad_Size", "Scale_Factor",
}
Longest_Value = 60

stat_search = ""
stat_filter = ""
stat_trail = {}   -- the objects opened one from another; the last one is shown

function Edit_Stats(what)
	stat_trail = { Object_Values.Get_Key(what) }
	stat_filter = ""
	Open_Panel("stats")
end

function Draw_Stats()
	local panel = { Text("Hint", "Saved for " .. (Object_Values.Get_Game_Name() ~= "" and Object_Values.Get_Game_Name() or "this game") .. " · used only in the sandbox") }
	local key = stat_trail[table.getn(stat_trail)]
	if key then
		Add_Object(panel, key)
	else
		Add_Search(panel)
	end

	local changed = table.getn(Object_Values.Get_Changed())
	table.insert(panel, {
		Type = "Footer",
		Text("Label", changed > 0 and changed .. " changed" or "No changes"),
		{ Type = "Button", Text = "Export XML", Disabled = changed == 0, On_Click = function() Object_Values.Save_File("sandbox-stat-changes") end },
		{ Type = "Button", Text = "Reset all", Style = "Danger", Disabled = changed == 0, On_Click = function()
			Object_Values.Reset_All()
			Draw()
		end },
	})
	return panel
end

-- ---- finding an object ---------------------------------------------------------------------------------------------

function Add_Search(panel)
	local row = {
		Type = "Row",
		{ Type = "Input", Text = stat_search, Placeholder = "Find a unit, structure, projectile or hard point", On_Change = function(text)
			stat_search = text
			Draw()
		end },
	}
	local selected = Battlefield.Get_Selected()[1]
	if selected then
		table.insert(row, { Type = "Button", Text = "Selected", On_Click = function() Edit_Stats(selected) end })
	end
	table.insert(panel, row)

	local searching = string.len(stat_search) >= 2
	local found = searching and Object_Values.Find(stat_search) or Object_Values.Get_Changed()
	local list = { Type = "List" }
	for _, object in ipairs(found) do
		table.insert(list, {
			Type = "Item", Icon = object.Icon, Icon_Text = string.upper(string.sub(object.Tag, 1, 2)), Text = object.Label,
			Note = object.Name .. " · " .. object.Tag .. (searching and "" or " · changed"),
			Value = object.Key, On_Click = function(key)
				stat_trail = { key }
				stat_filter = ""
				Draw()
			end,
		})
	end
	if table.getn(found) == 0 then
		table.insert(list, Text("Empty", searching and "Nothing matches." or "Type at least two letters, or select a unit and press Selected."))
	end
	table.insert(panel, list)
end

-- ---- one object ----------------------------------------------------------------------------------------------------

function Add_Object(panel, key)
	local object = Object_Values.Get(key)
	table.insert(panel, Trail())
	table.insert(panel, { Type = "Item", Icon = object.Icon, Icon_Text = string.upper(string.sub(object.Tag, 1, 2)), Text = object.Label, Note = object.Name .. " · " .. object.Tag })

	local fields = {}
	local by_name = {}
	for _, field in ipairs(Object_Values.Get_Fields(key)) do
		table.insert(fields, field)
		by_name[string.lower(field.Field)] = field
	end
	local is_main = {}
	local main = {}
	for _, name in ipairs(Main_Fields) do
		local field = by_name[string.lower(name)]
		if field then
			is_main[field.Field] = true
			table.insert(main, Field_Row(key, field))
		end
	end
	if table.getn(main) > 0 then
		table.insert(panel, Text("Section", "Main values"))
		for _, row in ipairs(main) do
			table.insert(panel, row)
		end
	end

	local links = { Type = "Links" }
	for _, target in ipairs(Object_Values.Get_Links(key)) do
		local plain_name = string.gsub(target.Name, "_", " ")
		table.insert(links, {
			Type = "Button", Text = target.Label == plain_name and target.Name or target.Label .. " (" .. target.Name .. ")",
			Value = target.Key, On_Click = function(picked)
				table.insert(stat_trail, picked)
				stat_filter = ""
				Draw()
			end,
		})
	end
	if table.getn(links) > 0 then
		table.insert(panel, Text("Section", "Weapons and parts"))
		table.insert(panel, links)
	end

	table.insert(panel, Text("Section", "All values"))
	table.insert(panel, { Type = "Input", Text = stat_filter, Placeholder = "Filter values", On_Change = function(text)
		stat_filter = text
		Draw()
	end })
	local wanted = string.lower(stat_filter)
	for _, field in ipairs(fields) do
		if not is_main[field.Field] and string.len(field.Value) <= Longest_Value
			and (wanted == "" or string.find(string.lower(field.Field), wanted, 1, true)) then
			table.insert(panel, Field_Row(key, field))
		end
	end

	local standing = table.getn(Object_Values.Get_Units(key))
	table.insert(panel, {
		Type = "Chips",
		{ Type = "Button", Text = standing > 0 and "Respawn " .. standing .. " on the field" or "None on the field", Disabled = standing == 0,
			Tip = "Replace the units of this type with new ones that use the changed values", On_Click = function() Respawn(key) end },
		{ Type = "Button", Text = "Reset this", Style = "Danger", On_Click = function()
			Object_Values.Reset(key)
			Draw()
		end },
	})
end

function Trail()
	local crumbs = { Type = "Crumbs", { Type = "Button", Style = "Link", Text = "All", On_Click = function()
		stat_trail = {}
		Draw()
	end } }
	for index, key in ipairs(stat_trail) do
		table.insert(crumbs, Plain("›"))
		table.insert(crumbs, { Type = "Button", Style = "Link", Text = Object_Values.Get(key).Label, Value = index, On_Click = function(last)
			while table.getn(stat_trail) > last do
				table.remove(stat_trail)
			end
			Draw()
		end })
	end
	return crumbs
end

function Field_Row(key, field)
	return {
		Type = "Field", Label = string.gsub(field.Field, "_", " ") .. "", Text = field.Value, Numeric = field.Numeric, Selected = field.Changed,
		Tip = field.Changed and field.Field .. "\nGame value: " .. field.Original or field.Field,
		On_Commit = function(value) Change_Value(key, field.Field, field.Value, value) end,
		On_Reset = function() Change_Value(key, field.Field, field.Value, nil) end,
	}
end

-- Health and shield points change on the units already on the field at once; everything else takes effect with the next
-- unit, which Respawn brings about.
function Change_Value(key, field, before, after)
	if after then
		Object_Values.Set(key, field, after)
	else
		for _, now in ipairs(Object_Values.Get_Fields(key)) do
			if now.Field == field then
				after = now.Original
			end
		end
		Object_Values.Reset(key, field)
	end

	local scaled = { tactical_health = "Health", shield_points = "Shield" }
	local kind = scaled[string.lower(field)]
	local from, to = tonumber(before), tonumber(after)
	if kind and from and to and from > 0 and to > 0 then
		for _, unit in ipairs(Object_Values.Get_Units(key)) do
			Battlefield.Scale(unit, key, kind, to / from)
		end
	end
	Draw()
end

function Respawn(key)
	for _, unit in ipairs(Object_Values.Get_Units(key)) do
		local team = Battlefield.Get_Team(unit)
		if team then
			local name = Battlefield.Get_Type_Name(unit)
			local position = unit.Get_Position()
			local facing = Battlefield.Get_Facing(unit)
			local era = Battlefield.Get_Era(unit)
			Battlefield.Remove(unit)
			Battlefield.Spawn(name, team, position, facing, era, Draw)
		end
	end
	Draw()
end
