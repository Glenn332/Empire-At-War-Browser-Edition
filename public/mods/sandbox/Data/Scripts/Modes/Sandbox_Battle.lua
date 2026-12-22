-- Sandbox, the panel "Battle controls": time, rules for everyone, and clearing the field.

Speeds = { 0.25, 0.5, 1, 2, 4 }

function Draw_Battle()
	local paused = Battlefield.Is_Paused()
	local time = { Type = "Chips", { Type = "Button", Text = paused and "Resume" or "Pause", Selected = paused, On_Click = function()
		Battlefield.Toggle_Pause()
		Draw()
	end } }
	for _, speed in ipairs(Speeds) do
		table.insert(time, { Type = "Button", Text = speed .. "×", Selected = speed == Battlefield.Get_Speed(), Value = speed, On_Click = function(picked)
			Battlefield.Set_Speed(picked)
			Draw()
		end })
	end

	return {
		Text("Label", "Time"),
		time,
		Text("Label", "Rules"),
		{ Type = "Toggle", Text = "Ceasefire: nobody engages on their own", On = Is_Ceasefire(), On_Change = function(on)
			for team = 1, Teams.Get_Count() do
				Teams.Set_Engaging(team, not on)
			end
			Draw()
		end },
		{ Type = "Toggle", Text = "Fog of war (for the team you play)", On = Battlefield.Has_Fog(), On_Change = function(on)
			Battlefield.Set_Fog(on)
			Draw()
		end },
		Carrier_Switch(),
		Text("Label", "Battlefield"),
		{ Type = "Chips",
			{ Type = "Button", Text = "Heal everything", On_Click = function()
				Every_Team(function(team)
					for _, unit in ipairs(Teams.Get_Units(team)) do
						Battlefield.Heal(unit)
					end
				end)
			end },
			{ Type = "Button", Text = "Clear all units", Style = "Danger", On_Click = function() Every_Team(Teams.Remove_Units) end },
			{ Type = "Button", Text = "Clear placed props", Style = "Danger", On_Click = function()
				for _, entry in ipairs(Battlefield.Get_Placed()) do
					if entry.Is_Prop then
						Battlefield.Remove(entry.Object)
					end
				end
			end },
		},
		Text("Hint", "Leave the sandbox from the game menu (Esc with no panel open)."),
	}
end

function Is_Ceasefire()
	for team = 1, Teams.Get_Count() do
		if Teams.Is_Engaging(team) then
			return false
		end
	end
	return true
end

function Carrier_Switch()
	if Battle.Is_Land() then
		return Text("Plain", "")
	end
	return { Type = "Toggle", Text = "Carriers launch fighters and bombers", On = Battlefield.Has_Carrier_Launches(), On_Change = function(on)
		Battlefield.Set_Carrier_Launches(on)
		Draw()
	end }
end

function Every_Team(action)
	for team = 1, Teams.Get_Count() do
		action(team)
	end
end
