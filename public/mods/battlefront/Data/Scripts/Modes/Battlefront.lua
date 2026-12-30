-- Battlefront: you fight as one soldier or pilot of a battle.
--
-- The game runs the units, the controls and the drawing. This script holds the rules of the reinforcements: how many a
-- team starts with, what costs them and when a team is beaten. Land and space have rules of their own, and so have
-- the choice of units (Battlefront_Units), the orders of the AI (Battlefront_Squads, Battlefront_Fleet), the words on
-- the screen (Battlefront_Screens), how a unit plays (Battlefront_Control) and hangars and boarding
-- (Battlefront_Hangars).

require("Modes/Battlefront_Land")
require("Modes/Battlefront_Space")
require("Modes/Battlefront_Units")
require("Modes/Battlefront_Squads")
require("Modes/Battlefront_Fleet")
require("Modes/Battlefront_Screens")
require("Modes/Battlefront_Control")
require("Modes/Battlefront_Hangars")

function Definitions()
	ServiceRate = 1
	Next_Drain = 0
	Out_Since = {}
	Plans = {}
	Warned = {}
	Vehicles_Sent = {}
end

-- One player of every team that is still in the battle. A team shares its reinforcements.
function Teams()
	local teams = {}
	for _, player in pairs(Battle.Get_Players()) do
		local known = Battle.Is_Defeated(player)
		for _, other in pairs(teams) do
			known = known or player.Is_Ally(other)
		end
		if not known then
			table.insert(teams, player)
		end
	end
	return teams
end

function On_Battle_Start()
	local tickets = Battle.Is_Land() and Battle.Get_Setting("Land_Tickets") or Battle.Get_Setting("Space_Tickets")
	for _, player in pairs(Teams()) do
		Reinforcements.Set(player, tickets)
	end
	Set_Hero_Rules()
	Set_Control_Rules()
	Set_Screens()
	if Battle.Is_Conquest() then
		-- Here the numbers come from the companies and ships that were sent.
		Reinforcements.Set_Lives_Per_Soldier(Battle.Get_Setting("Conquest_Tickets") / 10)
	end
end

function On_Casualty(player, kind)
	Land_Casualty(player, kind)
end

function On_Reinforced(player, size, count, replacement)
	Space_Reinforced(player, size, count, replacement)
end

function On_Update()
	if Battle.Is_Land() then
		Land_Update()
	else
		Space_Update()
	end
end
