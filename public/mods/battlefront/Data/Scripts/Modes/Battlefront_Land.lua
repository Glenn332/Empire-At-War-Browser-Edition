-- Land: every soldier and vehicle lost costs reinforcements, and so does letting the enemy hold most command posts.

local COST = { Soldier = 1, Vehicle = 2 }
local DRAIN_EVERY = 5
local DRAIN = 1
-- How long a team without reinforcements can keep its last units out of a skirmish, in seconds.
local LAST_STAND = 90

function Land_Casualty(player, kind)
	Reinforcements.Take(player, COST[kind])
end

local function Drain(teams)
	local posts = Battle.Count_Points()
	for _, holder in pairs(teams) do
		if Battle.Count_Points(holder) * 2 > posts then
			for _, other in pairs(teams) do
				if other ~= holder and Reinforcements.Get(other) > 0 and not Reinforcements.Are_Cut_Off(other) then
					Reinforcements.Take(other, DRAIN)
				end
			end
		end
	end
end

-- Whether another team out of reinforcements should fall before this one: it has fewer units left, or as many and it ran
-- out earlier.
local function Another_Falls_First(player, teams)
	local forces, since = Reinforcements.Count_Forces(player), Out_Since[player.Get_ID()]
	for _, other in pairs(teams) do
		local other_since = Out_Since[other.Get_ID()]
		if other ~= player and other_since then
			local other_forces = Reinforcements.Count_Forces(other)
			return forces > other_forces or (forces == other_forces and since > other_since)
		end
	end
	return false
end

-- A team out of reinforcements fights on with what it has. It is beaten when nothing is left, or when its time is up.
-- A landing force cut off from orbit has no such clock: its units fight until the last one falls. Neither has a
-- conquest: a raid by one hero never has reinforcements, and the battle goes on for as long as the hero lives.
local function Last_Stand(teams, now)
	local standing = false
	for _, player in pairs(teams) do
		local id = player.Get_ID()
		if Reinforcements.Get(player) > 0 or Reinforcements.Are_Cut_Off(player) then
			Out_Since[id] = nil
		else
			Out_Since[id] = Out_Since[id] or now
			standing = true
			if Reinforcements.Count_Forces(player) == 0 and not Reinforcements.Are_Arriving(player) then
				Battle.Defeat(player)
			end
		end
	end
	Reinforcements.Set_Last_Stand(standing)
	if Battle.Is_Conquest() then
		return
	end
	teams = Teams()
	for _, player in pairs(teams) do
		local since = Out_Since[player.Get_ID()]
		if since and now - since >= LAST_STAND and table.getn(Teams()) > 1 and not Another_Falls_First(player, teams) then
			Battle.Defeat(player)
		end
	end
end

function Land_Update()
	local now, teams = Battle.Get_Time(), Teams()
	if now >= Next_Drain then
		Next_Drain = now + DRAIN_EVERY
		Drain(teams)
	end
	Warn_Low(teams)
	Last_Stand(teams, now)
end
