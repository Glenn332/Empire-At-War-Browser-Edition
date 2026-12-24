-- Sandbox, the panel "Teams": who is in the battle, which team you play, and how each team behaves.

Team_Colors = {
	"#3686f2", "#e0352b", "#f7c90d", "#3fc45a", "#b05cf0", "#ff8a1f", "#27c9c9", "#f06aa8", "#ffffff", "#8a5a2b", "#9fd13a", "#3a3aa8",
}

new_team = nil   -- what the "Add a team" box has picked: { Slot, Color }

function Teams_In_Battle()
	local teams = {}
	for team = 1, Teams.Get_Count() do
		if Teams.Is_In_Battle(team) then
			table.insert(teams, team)
		end
	end
	table.sort(teams, function(a, b) return Teams.Get_Number(a) < Teams.Get_Number(b) end)
	return teams
end

function Team_Name(team)
	return "Team " .. (Teams.Get_Number(team) or team)
end

function Draw_Teams()
	local played = Teams.Get_Played()
	local panel = {
		Text("Hint", played
			and "You play " .. Team_Name(played) .. ". Units of other teams can still be clicked to look at them."
			or "You are watching. Click any unit to look at it; Play as a team to give it orders."),
	}
	for _, team in ipairs(Teams_In_Battle()) do
		table.insert(panel, Team_Card(team, team == played))
	end
	table.insert(panel, Add_Team_Box())
	table.insert(panel, Text("Hint",
		"The computer commander gives the team orders and builds as in a skirmish; it is never on for the team you play. " ..
		"A team that does not engage on its own only fires at what it is ordered to attack."))
	return panel
end

function Team_Card(team, is_played)
	return {
		Type = "Card", Color = Teams.Get_Color(team), Selected = team == place_for,
		{ Type = "Heading",
			{ Type = "Row", { Type = "Swatch", Color = Teams.Get_Color(team) }, Plain(Team_Name(team)) },
			{ Type = "Row",
				Text("Small", Teams.Get_Faction_Label(team) .. " · " .. Teams.Count_Units(team) .. " units"),
				{ Type = "Button", Style = "Close", Text = "×", Value = team, On_Click = Remove_Team,
					Disabled = table.getn(Teams_In_Battle()) <= 1, Tip = "Remove the team and all its units from the battle" },
			},
		},
		{ Type = "Row",
			{ Type = "Button", Text = "Place for", Selected = team == place_for, Value = team, On_Click = Place_For },
			is_played
				and { Type = "Button", Text = "Stop playing", Selected = true, On_Click = Stop_Playing, Tip = "Watch again; the team keeps its units" }
				or { Type = "Button", Text = "Play as", Value = team, On_Click = Play_As },
			{ Type = "Button", Style = "Danger", Text = "Clear", Value = team, On_Click = function(picked)
				Teams.Remove_Units(picked)
				Draw()
			end },
		},
		{ Type = "Grid",
			{ Type = "Toggle", Text = "AI commander", On = Teams.Has_Commander(team), Value = team, On_Change = Set_Commander },
			{ Type = "Toggle", Text = "Engages on its own", On = Teams.Is_Engaging(team), Value = team, On_Change = function(on, picked)
				Teams.Set_Engaging(picked, on)
				Draw()
			end },
			{ Type = "Toggle", Text = "Invulnerable", On = Teams.Is_Invulnerable(team), Value = team, On_Change = function(on, picked)
				Teams.Set_Invulnerable(picked, on)
				Draw()
			end },
		},
	}
end

-- Plays the team from now on: its commander goes off and new units are placed for it.
function Play_As(team)
	Teams.Set_Commander(team, false)
	Teams.Play(team)
	place_for = team
	Draw()
end

-- Back to watching: the team keeps its units and its switches, and nobody plays it.
function Stop_Playing()
	Teams.Stop_Playing()
	Draw()
end

function Set_Commander(on, team)
	if on and team == Teams.Get_Played() then
		Battle.Message("The team you play has no computer commander")
	else
		Teams.Set_Commander(team, on)
	end
	Draw()
end

function Remove_Team(team)
	if table.getn(Teams_In_Battle()) <= 1 then
		return
	end
	Teams.Remove_Units(team)
	Teams.Set_Commander(team, false)
	Teams.Set_Engaging(team, true)
	Teams.Set_Invulnerable(team, false)
	if Teams.Get_Played() == team then
		Teams.Stop_Playing()
	end
	Teams.Set_In_Battle(team, false)
	if place_for == team then
		place_for = Teams.Get_Played() or Teams_In_Battle()[1]
	end
	Draw()
end

-- Adding a team brings a free slot into the battle, with the faction and colour picked here.
function Add_Team_Box()
	local box = { Type = "Card", Dashed = true, Text("Label", "Add a team") }
	local free = {}
	for team = 1, Teams.Get_Count() do
		if not Teams.Is_In_Battle(team) then
			table.insert(free, team)
		end
	end
	if table.getn(free) == 0 then
		table.insert(box, Text("Hint", "All " .. Teams.Get_Count() .. " teams are in the battle."))
		return box
	end

	local factions = {}
	local slot_of = {}
	for _, team in ipairs(free) do
		local faction = Teams.Get_Faction(team)
		if not slot_of[faction] then
			slot_of[faction] = team
			table.insert(factions, { Text = Teams.Get_Faction_Label(team), Value = team })
		end
	end
	local colors = Free_Colors()
	new_team = new_team or { Slot = free[1] }
	if Teams.Is_In_Battle(new_team.Slot) then
		new_team.Slot = free[1]
	end
	new_team.Slot = slot_of[Teams.Get_Faction(new_team.Slot)]
	if not Contains(colors, new_team.Color) then
		new_team.Color = colors[1]
	end

	table.insert(box, {
		Type = "Row",
		{ Type = "Choice", Options = factions, Value = new_team.Slot, Tip = "Faction", On_Change = function(slot)
			new_team.Slot = slot
			Draw()
		end },
		{ Type = "Button", Text = "Add team", On_Click = function()
			Add_Team(new_team.Slot, new_team.Color)
			new_team = nil
			Draw()
		end },
	})
	local swatches = { Type = "Swatches" }
	for _, color in ipairs(colors) do
		table.insert(swatches, { Type = "Button", Style = "Swatch", Color = color, Selected = color == new_team.Color, Tip = "Team colour", Value = color, On_Click = function(picked)
			new_team.Color = picked
			Draw()
		end })
	end
	table.insert(box, swatches)
	return box
end

-- Teams are called by the lowest number no other team has.
function Add_Team(team, color)
	local taken = {}
	for _, other in ipairs(Teams_In_Battle()) do
		taken[Teams.Get_Number(other)] = true
	end
	local number = 1
	while taken[number] do
		number = number + 1
	end
	if color then
		Teams.Set_Color(team, color)
	end
	Teams.Set_Number(team, number)
	Teams.Set_In_Battle(team, true)
	Teams.Set_Engaging(team, false)
	place_for = team
end

function Free_Colors()
	local taken = {}
	for _, team in ipairs(Teams_In_Battle()) do
		taken[string.lower(Teams.Get_Color(team))] = true
	end
	local colors = {}
	for _, color in ipairs(Team_Colors) do
		if not taken[color] then
			table.insert(colors, color)
		end
	end
	return colors
end

function Contains(list, value)
	for _, entry in ipairs(list) do
		if entry == value then
			return true
		end
	end
	return false
end
