-- What the squads of soldiers nobody plays do on land. Every two seconds the game describes the battle of a side and this
-- script gives every squad a point to attack or defend, or a vehicle to hunt.

-- Losses count this long, and near a point they count against it.
local LOSS_TIME, LOSS_REACH = 18, 420
-- Known enemies this close to a point threaten it.
local THREAT_REACH = 350
-- With less than this share of its tickets left, a side sends everyone at its main target.
local LAST_TICKETS = 0.2
-- A side regroups after losing this share of its soldiers, and at least this many.
local HEAVY_LOSSES, LEAST_LOSSES = 0.3, 3
-- A main attack that lost this many soldiers after this long is left alone for a while.
local FAILED_LOSSES, FAILED_AFTER, AVOID_TIME = 3, 12, 18
-- The share of the free squads that goes for the main target.
local MAIN_EFFORT = 0.6
-- How much nearer a point counts to a squad already on its way there, and to the squad that stayed behind before.
local SAME_POINT, SAME_RESERVE = 240, 350

local function Distance(a, b)
	return math.sqrt((a.X - b.X) ^ 2 + (a.Y - b.Y) ^ 2)
end

-- How many of these are close to a point; a vehicle counts for two. A large battle asks this thousands of times, so it
-- looks at one direction first.
local function Count_Near(point, list, reach)
	local x, y, total = point.X, point.Y, 0
	for i = 1, table.getn(list) do
		local other = list[i]
		local across = other.X - x
		if across < reach and across > -reach and across ^ 2 + (other.Y - y) ^ 2 < reach ^ 2 then
			total = total + (other.Soldier == false and 2 or 1)
		end
	end
	return total
end

local function Can_Go(squad, point)
	for _, id in ipairs(squad.Avoids) do
		if id == point.Id then
			return false
		end
	end
	return true
end

-- The highest score first, and of equal ones the earlier.
local function Sort_By_Score(entries)
	for place, entry in ipairs(entries) do
		entry.Place = place
	end
	table.sort(entries, function(a, b)
		if a.Score ~= b.Score then
			return a.Score > b.Score
		end
		return a.Place < b.Place
	end)
end

local function Entry_Of(entries, id)
	for _, entry in ipairs(entries) do
		if entry.Point.Id == id then
			return entry
		end
	end
end

-- Where a side's soldiers come from: the points they can land at, or else the squads themselves.
local function Origins_Of(battle)
	local origins = {}
	for _, point in ipairs(battle.Points) do
		if point.Source then
			table.insert(origins, point)
		end
	end
	return table.getn(origins) > 0 and origins or battle.Squads, table.getn(origins)
end

-- Rates the points held by the side by how much they need help, and the others by how good a target they are.
local function Rate_Points(battle, losses)
	local defending, attacking = {}, {}
	local origins, sources = Origins_Of(battle)
	for _, point in ipairs(battle.Points) do
		local threat = Count_Near(point, battle.Contacts, THREAT_REACH)
		local lost = Count_Near(point, losses, LOSS_REACH)
		if point.Locked then
			-- Nobody can take it, though soldiers may still land there.
		elseif point.Owned then
			local last = sources == 1 and point.Source
			local score = (last and 6 or point.Reinforcements and 2 or 0) + (point.Enemy_Taking and 8 or 0) + threat + math.min(3, lost)
			table.insert(defending, { Point = point, Score = score, Threat = threat, Contested = point.Enemy_Taking, Last = last })
		else
			local travel = Distance(point, origins[1])
			for _, origin in ipairs(origins) do
				travel = math.min(travel, Distance(point, origin))
			end
			local score = (point.Reinforcements and 3 or 1) + (point.We_Are_Taking and 3 or 0) - travel / 900
				- math.max(0, threat - battle.Vehicles * 2) * 0.35 - math.min(6, lost) * 0.85
			table.insert(attacking, { Point = point, Score = score, Losses = lost })
		end
	end
	return defending, attacking
end

-- The main target. A side keeps to it, unless the attack fails; then it tries elsewhere for a while.
local function Choose_Target(plan, attacking, now)
	local current = Entry_Of(attacking, plan.Target)
	local several = table.getn(attacking) > 1
	if current and several and now - plan.Since >= FAILED_AFTER and current.Losses >= FAILED_LOSSES then
		plan.Avoid = current.Point.Id
		plan.Avoid_Until = now + AVOID_TIME
	end
	if plan.Avoid and (plan.Avoid_Until <= now or not several) then
		plan.Avoid = nil
	end
	for _, entry in ipairs(attacking) do
		entry.Score = entry.Score + (entry == current and 1.5 or 0) - (entry.Point.Id == plan.Avoid and 100 or 0)
	end
	Sort_By_Score(attacking)
	local target = attacking[1] and attacking[1].Point
	if plan.Target ~= (target and target.Id) then
		plan.Target = target and target.Id
		plan.Since = now
	end
	return target
end

-- Sends the nearest free squad to a point and returns it.
local function Send(free, point, order, reserve)
	local x, y, chosen, best = point.X, point.Y, nil, nil
	for place = 1, table.getn(free) do
		local squad = free[place]
		if squad.Avoids[1] == nil or Can_Go(squad, point) then
			local cost = math.sqrt((squad.X - x) ^ 2 + (squad.Y - y) ^ 2) - (squad.Point == point.Id and SAME_POINT or 0) - (squad.Id == reserve and SAME_RESERVE or 0)
			if not best or cost < best then
				chosen, best = place, cost
			end
		end
	end
	if not chosen then
		return nil
	end
	local squad = table.remove(free, chosen)
	order(squad, point)
	return squad
end

-- The squad with the most rockets goes after the nearest enemy vehicle.
local function Send_Hunters(free, contacts)
	local hunter, most = nil, 0
	for place, squad in ipairs(free) do
		if squad.Anti_Armor > most or (squad.Anti_Armor == most and most > 0 and squad.Role == "Hunt") then
			hunter, most = place, squad.Anti_Armor
		end
	end
	if not hunter then
		return
	end
	local prey
	for _, contact in ipairs(contacts) do
		if (contact.Kind == "VEHICLE" or contact.Kind == "AIR") and not contact.Soldier
			and (not prey or Distance(contact, free[hunter]) < Distance(prey, free[hunter])) then
			prey = contact
		end
	end
	if prey then
		Orders.Hunt(table.remove(free, hunter), prey)
	end
end

-- Whether the losses are too heavy to go on before more soldiers arrive.
local function Must_Regroup(battle, losses)
	local soldiers = 0
	for _, squad in ipairs(battle.Squads) do
		soldiers = soldiers + squad.Size
	end
	local lost = table.getn(losses)
	return lost >= math.max(LEAST_LOSSES, soldiers * HEAVY_LOSSES) and (not battle.Supplied or battle.Incoming < lost)
end

-- Helps the points under attack first, but leaves a squad for the main target unless the last landing point may fall.
local function Rescue(free, defending, target, urgent, reserve)
	for _, entry in ipairs(defending) do
		if entry.Threat > 0 or entry.Contested then
			local crisis = entry.Last and (entry.Contested or entry.Threat >= 4)
			local spare = table.getn(free)
			if not (crisis or not target or (entry.Contested and not urgent)) then
				spare = math.max(0, spare - 1)
			end
			local wanted = 1 + math.floor(entry.Threat / 4) + (entry.Contested and 1 or 0) + (crisis and 1 or 0)
			for _ = 1, math.min(wanted, spare) do
				if not Send(free, entry.Point, Orders.Defend_Point, reserve) then
					break
				end
			end
		end
	end
end

-- Most squads go for the main target together, the others for a second one. A side short of tickets sends all.
local function Attack(free, attacking, target, plan, urgent)
	local count = table.getn(free)
	if not urgent then
		count = math.min(count, math.max(2, math.ceil(count * MAIN_EFFORT)))
	end
	for _ = 1, count do
		if not Send(free, target, Orders.Attack_Point) then
			break
		end
	end
	for _, entry in ipairs(attacking) do
		if entry.Point ~= target and entry.Point.Id ~= plan.Avoid then
			while Send(free, entry.Point, Orders.Attack_Point) do end
			return
		end
	end
end

-- A squad that is left goes wherever it can.
local function Send_Anywhere(squad, attacking, defending, plan, last_stand)
	for _, entry in ipairs(attacking) do
		if entry.Point.Id ~= plan.Avoid and Can_Go(squad, entry.Point) then
			return Orders.Attack_Point(squad, entry.Point)
		end
	end
	for _, entry in ipairs(defending) do
		if not last_stand and Can_Go(squad, entry.Point) then
			return Orders.Defend_Point(squad, entry.Point)
		end
	end
	Orders.Advance(squad)
end

function On_Command_Squads(player, battle)
	if table.getn(battle.Squads) == 0 then
		Plans[player.Get_ID()] = nil
		return Orders.Set_Rally_Point(player, nil)
	end
	local now = Battle.Get_Time()
	local plan = Plans[player.Get_ID()] or { Since = now }
	Plans[player.Get_ID()] = plan

	local losses = {}
	for _, loss in ipairs(battle.Losses) do
		if loss.Age < LOSS_TIME then
			table.insert(losses, loss)
		end
	end
	local urgent = battle.Tickets_Left <= LAST_TICKETS
	local regroup = not urgent and Must_Regroup(battle, losses)
	local defending, attacking = Rate_Points(battle, losses)
	Sort_By_Score(defending)
	local target = Choose_Target(plan, attacking, now)

	local emergency
	for _, entry in ipairs(defending) do
		if entry.Contested or entry.Threat > 0 then
			emergency = entry.Point
			break
		end
	end
	local safest = defending[1] and defending[1].Point
	Orders.Set_Rally_Point(player, emergency or target or safest)
	-- When a side of a conquest has no reinforcements left, or a raid never had any, every squad goes for the nearest
	-- enemy it can see or the nearest point to take or save, whichever is closer.
	if battle.Last_Stand and Battle.Is_Conquest() then
		plan.Reserve = nil
		for _, squad in ipairs(battle.Squads) do
			Orders.Advance(squad)
		end
		return
	end

	local free = {}
	for _, squad in ipairs(battle.Squads) do
		table.insert(free, squad)
	end
	local before = plan.Reserve
	Rescue(free, defending, target, urgent, before)
	-- With no point in danger one squad of a larger side stays behind.
	local stays = safest and not urgent and not emergency and not battle.Last_Stand and table.getn(battle.Squads) >= 4
	local reserve = stays and table.getn(free) > 1 and Send(free, safest, Orders.Defend_Point, before)
	plan.Reserve = reserve and reserve.Id or nil
	if regroup and safest and table.getn(free) > 2 then
		Send(free, safest, Orders.Defend_Point, before)
	end
	if table.getn(free) >= 3 then
		Send_Hunters(free, battle.Contacts)
	end
	if target then
		Attack(free, attacking, target, plan, urgent)
	end
	for _, squad in ipairs(free) do
		Send_Anywhere(squad, attacking, defending, plan, battle.Last_Stand)
	end
end
