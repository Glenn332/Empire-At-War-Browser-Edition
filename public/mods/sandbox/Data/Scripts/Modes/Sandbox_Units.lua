-- Sandbox, the panel "Selected units": what is selected on the battlefield and what to do with it.

give_to = nil

function Draw_Selection()
	local selected = Battlefield.Get_Selected()
	if table.getn(selected) == 0 then
		return { Text("Empty", "Select units on the battlefield to act on them here.") }
	end

	local names = {}
	local kinds = {}
	for _, unit in ipairs(selected) do
		local name = Battlefield.Get_Type_Name(unit)
		if not kinds[name] then
			kinds[name] = { Count = 0, Unit = unit }
			table.insert(names, name)
		end
		kinds[name].Count = kinds[name].Count + 1
	end
	local list = { Type = "List", Height = 180 }
	for _, name in ipairs(names) do
		local kind = kinds[name]
		table.insert(list, {
			Type = "Item", Icon = Object_Values.Get(Object_Values.Get_Key(kind.Unit)).Icon, Icon_Text = kind.Count,
			Text = kind.Count .. " × " .. Battlefield.Get_Label(kind.Unit), Note = name .. " · edit stats",
			Value = name, On_Click = Edit_Stats,
		})
	end

	local function for_each(action)
		return function()
			for _, unit in ipairs(Battlefield.Get_Selected()) do
				action(unit)
			end
			Draw()
		end
	end
	local teams = {}
	for _, team in ipairs(Teams_In_Battle()) do
		table.insert(teams, { Text = Team_Name(team), Value = team })
	end
	if not give_to or not Teams.Is_In_Battle(give_to) then
		give_to = place_for
	end

	return {
		Text("Label", table.getn(selected) .. " selected"),
		list,
		{ Type = "Chips",
			{ Type = "Button", Text = "Heal", On_Click = for_each(Heal_Object) },
			{ Type = "Button", Text = "Copy", On_Click = for_each(Copy_Object) },
			{ Type = "Button", Text = "Destroy", Style = "Danger", On_Click = for_each(Battlefield.Destroy) },
			{ Type = "Button", Text = "Remove", Style = "Danger", On_Click = for_each(Battlefield.Remove) },
		},
		{ Type = "Row",
			Text("Label", "Give to"),
			{ Type = "Choice", Options = teams, Value = give_to, Tip = "Team", On_Change = function(team)
				give_to = team
				Draw()
			end },
			{ Type = "Button", Text = "Give", On_Click = for_each(function(unit) Give_Object(unit, give_to) end) },
		},
		Text("Hint", "Remove takes units away without a death; Destroy kills them. Copy places the same units for the team you place for."),
	}
end
