-- Sandbox: place anything for any team and change it while the battle runs.
--
-- This file holds the rules: what the teams start with, what a click does, and what happens to units. The panels are in
-- the other Sandbox files; each has one function that lists what its panel shows, and Draw() shows the open one again
-- after every change.

require("Modes/Sandbox_Place")
require("Modes/Sandbox_Teams")
require("Modes/Sandbox_Units")
require("Modes/Sandbox_Stats")
require("Modes/Sandbox_Battle")

function Definitions()
	ServiceRate = 1

	place_for = 1       -- the team new units are placed for
	open_panel = nil    -- the key of the panel on the screen
	open_menu = nil     -- the object whose menu is open
	menu_is_unit = false
	armed = nil         -- the type being placed: { Name, Label, Group }
	moving = nil        -- the name of the object being moved

	-- Each picture is a line drawing on a 24 by 24 grid, written as an SVG path.
	Panels = {
		{ Key = "units", Title = "Place units", Draw = Draw_Units,
			Drawing = "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8v8M8 12h8" },
		{ Key = "objects", Title = "Structures & props", Draw = Draw_Objects,
			Drawing = "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" },
		{ Key = "teams", Title = "Teams", Draw = Draw_Teams,
			Drawing = "M5 21V4M5 4h12l-2.5 4L17 12H5" },
		{ Key = "selection", Title = "Selected units", Draw = Draw_Selection,
			Drawing = "M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12M12 2v4M12 18v4M2 12h4M18 12h4" },
		{ Key = "stats", Title = "Stat editor", Draw = Draw_Stats, Wide = true, After_Line = true,
			Drawing = "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M16 4a2 2 0 1 0 0 4a2 2 0 1 0 0-4M10 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4M18 16a2 2 0 1 0 0 4a2 2 0 1 0 0-4" },
		{ Key = "battle", Title = "Battle controls", Draw = Draw_Battle,
			Drawing = "M12 5a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 9v4l3 2M9 2h6" },
	}
end

-- ---- what the game tells the mode ----------------------------------------------------------------------------------

function On_Battle_Start()
	-- Every team starts with its units standing still: no computer commander and no engaging on their own.
	for team = 1, Teams.Get_Count() do
		Teams.Set_Engaging(team, false)
	end
	Battle.Message("Sandbox")
	Draw()
end

-- A saved battle was loaded: the script's own values are back, the screen is not.
function On_Battle_Loaded()
	if not Teams.Is_In_Battle(place_for) then
		place_for = Teams.Get_Played() or Teams_In_Battle()[1]
	end
	armed = nil
	moving = nil
	open_menu = nil
	Draw()
end

-- Left click. A unit of a team you do not play is selected, to look at it and act on it in the panel. Orders go only
-- to the team you play.
function On_Object_Clicked(object, shift)
	if Battlefield.Get_Team(object) == Teams.Get_Played() then
		return false
	end
	Battlefield.Select(object, shift)
	return true
end

-- Right click. While units of the team you play are selected it stays their order; otherwise it opens a menu.
function On_Object_Right_Clicked(object, is_unit)
	local played = Teams.Get_Played()
	if played then
		for _, unit in pairs(Battlefield.Get_Selected()) do
			if Battlefield.Get_Team(unit) == played then
				return false
			end
		end
	end
	open_menu = object
	menu_is_unit = is_unit
	Draw_Menu()
	return true
end

function On_Selection_Changed()
	if open_panel == "selection" then
		Draw()
	end
end

function On_Placing_Ended()
	armed = nil
	Draw()
end

function On_Values_Loaded()
	if open_panel == "stats" then
		Draw()
	end
end

function On_Escape()
	if open_menu then
		Close_Menu()
	elseif armed then
		Battlefield.Stop_Placing()
	elseif open_panel then
		Open_Panel(nil)
	else
		return false
	end
	return true
end

-- ---- the screen ----------------------------------------------------------------------------------------------------

function Draw()
	Draw_Rail()
	Draw_Note()
	for _, panel in ipairs(Panels) do
		if panel.Key == open_panel then
			local screen = panel.Draw()
			screen.Frame = "Pane"
			screen.Title = panel.Title
			screen.Wide = panel.Wide
			screen.On_Close = Close_Panel
			Screen.Show("Panel", screen)
			return
		end
	end
	Screen.Hide("Panel")
end

function Draw_Rail()
	local rail = {
		Frame = "Rail",
		{ Type = "Strip", Color = Teams.Get_Color(place_for), Tip = "Placing for " .. Team_Name(place_for) },
	}
	for _, panel in ipairs(Panels) do
		if panel.After_Line then
			table.insert(rail, { Type = "Divider" })
		end
		table.insert(rail, {
			Type = "Tool", Drawing = panel.Drawing, Tip = panel.Title, Selected = panel.Key == open_panel,
			On_Click = Toggle_Panel, Value = panel.Key,
		})
	end
	Screen.Show("Rail", rail)
end

-- The line at the top that says what the next click does.
function Draw_Note()
	if moving then
		Screen.Show("Note", {
			Frame = "Note",
			{ Type = "Line",
				Plain("Moving "), Bold(moving),
				Plain(" · click to put it down, wheel to turn · right click or Esc to cancel") },
		})
	elseif armed then
		local line = { Type = "Line", Plain("Click to place "), Bold((place_count > 1 and place_count .. " × " or "") .. armed.Label) }
		if armed.Group ~= "prop" then
			if armed.Is_Unit and unit_era then
				table.insert(line, Plain(" · Era " .. unit_era))
			end
			table.insert(line, Plain(" for "))
			table.insert(line, Bold(Team_Name(place_for)))
		end
		table.insert(line, Plain(" · drag for a line, wheel to turn · hold Shift to place more · right click or Esc to cancel"))
		Screen.Show("Note", { Frame = "Note", line })
	else
		Screen.Hide("Note")
	end
end

function Open_Panel(key)
	open_panel = key
	Draw()
end

function Toggle_Panel(key)
	Open_Panel(key ~= open_panel and key or nil)
end

function Close_Panel()
	Open_Panel(nil)
end

function Plain(text)
	return { Type = "Text", Style = "Plain", Text = text }
end

function Bold(text)
	return { Type = "Text", Style = "Bold", Text = text }
end

function Text(style, text)
	return { Type = "Text", Style = style, Text = text }
end

-- ---- the menu of an object -----------------------------------------------------------------------------------------

function Close_Menu()
	open_menu = nil
	Screen.Hide("Menu")
end

function Draw_Menu()
	local title = Battlefield.Get_Label(open_menu) or "Object"
	local menu = { Frame = "Menu", On_Close = Close_Menu }
	local function add(text, action, style, color, value)
		table.insert(menu, {
			Type = "Button", Style = style or "Menu", Text = text, Color = color, Value = value,
			On_Click = function(picked)
				local object = open_menu
				Close_Menu()
				action(object, picked)
			end,
		})
	end

	if menu_is_unit then
		local team = Battlefield.Get_Team(open_menu)
		table.insert(menu, Text("Title", title .. " · " .. Team_Name(team)))
		add("Move", Move_Object)
		add("Heal", Heal_Object)
		add("Copy", Copy_Object)
		add("Edit stats", Edit_Stats)
		for _, other in ipairs(Teams_In_Battle()) do
			if other ~= team then
				add("Give to " .. Team_Name(other), Give_Object, "Menu", Teams.Get_Color(other), other)
			end
		end
		add("Destroy", Battlefield.Destroy, "MenuDanger")
	else
		table.insert(menu, Text("Title", title))
		add("Move", Move_Object)
		add("Turn", function(object) Battlefield.Turn(object, 45) end)
	end
	add("Remove", Remove_Object, "MenuDanger")
	Screen.Show("Menu", menu)
end

-- ---- what can be done to units and objects -------------------------------------------------------------------------

function Move_Object(object)
	Battlefield.Start_Moving(object, function()
		moving = nil
		Draw()
	end)
	moving = Battlefield.Get_Label(object) or "object"
	Draw()
end

function Remove_Object(object)
	Battlefield.Remove(object)
	Draw()
end

function Heal_Object(object)
	Battlefield.Heal(object, Draw)
end

function Give_Object(object, team)
	Battlefield.Give(object, team, Draw)
end

-- The same type for the team you place for, a little aside and facing the middle of the map.
function Copy_Object(object)
	local x, y = object.Get_Position().Get_XYZ()
	local middle_x, middle_y = Battle.Get_Map_Center().Get_XYZ()
	x = x + 120
	y = y + 120
	local facing = math.deg(math.atan2(middle_y - y, middle_x - x))
	Battlefield.Spawn(object, place_for, Create_Position(x, y, 0), facing, Battlefield.Get_Era(object), Draw)
end
