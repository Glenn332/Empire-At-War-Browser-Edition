-- Hold the Centre: the side with the most units in the middle of the map scores, and the first to the target wins.
-- Mode and HUD are there for every game mode script, next to the game's own Lua functions.

ServiceRate = 0.25

local center, radius, target
local score = {}

function On_Mode_Start()
	center = Mode.Get_Map_Center()
	target = Mode.Get_Setting("Target")
	if Mode.Is_Land() then
		radius = Mode.Get_Setting("Radius_Land")
	else
		radius = Mode.Get_Setting("Radius_Space")
	end
	for index, player in pairs(Mode.Get_Players()) do
		score[index] = 0
	end
	HUD.Text("title", "HOLD THE CENTRE", 0.5, 0.17, { Size = 1.2 })
	HUD.Marker("centre", "CENTRE", center)
	Mode.Message("Hold the middle of the map for " .. target .. " seconds")
end

function On_Update(elapsed)
	if not center then return end
	local best, holder, tied = 0, nil, false
	local players = Mode.Get_Players()
	for index, player in pairs(players) do
		local units = Mode.Count_Units(player, center, radius)
		if units > best then
			best, holder, tied = units, index, false
		elseif units == best then
			tied = true
		end
	end
	if holder and not tied then
		score[holder] = score[holder] + elapsed
	end
	for index, player in pairs(players) do
		local row = 0.205 + 0.035 * (index - 1)
		HUD.Text("name" .. index, player.Get_Faction_Name(), 0.39, row, { Align = "right" })
		HUD.Bar("score" .. index, score[index] / target, 0.5, row + 0.005, { Width = 0.2 })
		HUD.Text("time" .. index, string.format("%d / %d", score[index], target), 0.61, row, { Align = "left" })
	end
	if holder and score[holder] >= target then
		Mode.End_Battle(players[holder])
	end
end
