-- Which units fight: what a side sends to replace its losses, which role a soldier has and what a hero asks.
-- How many units a side may have is in the mode's XML (Force_Limits).

-- Land: the share of losses that come back as a vehicle, and of the soldiers that are specialists.
local VEHICLES = 0.12
local SPECIALISTS = 0.2
-- Soldiers up to this many times the price of the cheapest are the basic troopers.
local BASIC_PRICE = 1.6
-- A melee soldier rarely gets across open ground, so few of them are sent.
local MELEE_RANGE, MELEE_WEIGHT = 80, 0.15
-- A side with weaker vehicles on the field than its strongest enemy gets them more often, one with stronger vehicles less
-- often: from a third to three times the share above. So one AT-AT faces several tanks. The first vehicles hardly tip
-- the scales: this much power counts for each side from the start.
local LEAST_OFTEN, MOST_OFTEN = 1 / 3, 3
local POWER_AT_START = 200

-- A soldier is a scout or heavy when it is this many times better than the usual soldier of its side.
local SCOUT_RANGE, HEAVY_HEALTH, HEAVY_FIREPOWER = 1.25, 1.6, 1.8

local HERO_COST = 1500
-- The shares of its health a hero loses every second and gains with a kill.
local HERO_DRAIN, HERO_REGAIN = 1 / 150, 0.08

-- Space: a side whose fleet is worth less than this share of the largest enemy fleet sends its bigger ships.
local BEHIND = 0.85
local CHEAPEST_SHIP = 200

function Set_Hero_Rules()
	-- In a conquest the hero was paid for on the galaxy map.
	Reinforcements.Set_Hero_Cost(Battle.Is_Conquest() and 0 or HERO_COST)
	Reinforcements.Set_Hero_Health(HERO_DRAIN, HERO_REGAIN)
end

-- One of these places in the list of choices, the heavier ones more often.
local function Draw(places, weight_of)
	local total, weights = 0, {}
	for i, place in ipairs(places) do
		weights[i] = weight_of(place)
		total = total + weights[i]
	end
	local at = GameRandom.Get_Float() * total
	for i, place in ipairs(places) do
		at = at - weights[i]
		if at <= 0 then
			return place
		end
	end
	return places[table.getn(places)]
end

local function Is_Melee(choice)
	return choice.Range < MELEE_RANGE
end

local function Without_Melee(places, choices)
	local ranged = {}
	for _, place in ipairs(places) do
		if not Is_Melee(choices[place]) then
			table.insert(ranged, place)
		end
	end
	return table.getn(ranged) > 0 and ranged or places
end

-- A specialist now and then, otherwise a basic trooper. The cheaper ones come more often.
local function Choose_Soldier(soldiers, choices)
	soldiers = Without_Melee(soldiers, choices)
	local cheapest = choices[soldiers[1]].Cost
	for _, place in ipairs(soldiers) do
		cheapest = math.min(cheapest, choices[place].Cost)
	end
	local basic, special = {}, {}
	for _, place in ipairs(soldiers) do
		local is_basic = choices[place].Cost <= math.max(cheapest * BASIC_PRICE, cheapest + 10)
		table.insert(is_basic and basic or special, place)
	end
	special = Without_Melee(special, choices)
	local from = basic
	if table.getn(special) > 0 and GameRandom.Get_Float() < SPECIALISTS then
		from = special
	end
	return Draw(from, function(place)
		return (Is_Melee(choices[place]) and MELEE_WEIGHT or 1) / math.sqrt(choices[place].Cost + 20)
	end)
end

-- In a conquest the companies with the most soldiers left send the next one.
local function Choose_From_Companies(soldiers, choices)
	return Draw(soldiers, function(place)
		local choice = choices[place]
		return math.max(0.1, choice.Reserve or 0) * (Is_Melee(choice) and MELEE_WEIGHT or 1)
	end)
end

-- Every type takes its turn: none comes again before all the others the side has now were sent. The strongest tend to come
-- first, so a big walker does not wait for the end of a short battle. A side with the stronger vehicles that has sent
-- every type starts over only once the enemy has caught up; until then this returns nothing.
local function Choose_Vehicle(player, vehicles, choices, lead)
	Vehicles_Sent = Vehicles_Sent or {}
	local id = player.Get_ID()
	local sent = Vehicles_Sent[id] or {}
	local waiting = {}
	for _, place in ipairs(vehicles) do
		if not sent[choices[place].Type.Get_Name()] then
			table.insert(waiting, place)
		end
	end
	if table.getn(waiting) == 0 then
		if lead > 1 then
			return nil
		end
		sent, waiting = {}, vehicles
	end
	local place = Draw(waiting, function(place) return math.max(1, choices[place].Power or 0) end)
	sent[choices[place].Type.Get_Name()] = true
	Vehicles_Sent[id] = sent
	return place
end

-- How many times stronger the vehicles of a player's team are than those of its strongest enemy.
local function Vehicle_Lead(player)
	local strongest = 0
	for _, other in pairs(Teams()) do
		if not other.Is_Ally(player) then
			strongest = math.max(strongest, Reinforcements.Get_Vehicle_Power(other))
		end
	end
	return (Reinforcements.Get_Vehicle_Power(player) + POWER_AT_START) / (strongest + POWER_AT_START)
end

local function Vehicle_Share(lead)
	return VEHICLES * math.min(MOST_OFTEN, math.max(LEAST_OFTEN, 1 / (lead * lead)))
end

local function Is_Behind(player)
	local largest = 0
	for _, other in pairs(Teams()) do
		if not other.Is_Ally(player) then
			largest = math.max(largest, Reinforcements.Get_Fleet_Value(other))
		end
	end
	return Reinforcements.Get_Fleet_Value(player) < largest * BEHIND
end

-- A side that is behind sends one of the dearer half of its ships, any other mostly the cheap ones.
local function Choose_Ship(player, choices)
	local ships = {}
	for place in ipairs(choices) do
		table.insert(ships, place)
	end
	local function cost(place) return math.max(CHEAPEST_SHIP, choices[place].Cost) end
	if not Is_Behind(player) then
		return Draw(ships, function(place) return 1 / math.sqrt(cost(place)) end)
	end
	table.sort(ships, function(a, b) return cost(a) < cost(b) end)
	local dearer = {}
	for i, place in ipairs(ships) do
		if i > math.floor(table.getn(ships) / 2) then
			table.insert(dearer, place)
		end
	end
	return Draw(dearer, function(place) return math.sqrt(cost(place)) end)
end

function On_Choose_Unit(player, choices)
	if not Battle.Is_Land() then
		return Choose_Ship(player, choices)
	end
	local soldiers, vehicles, companies = {}, {}, false
	for place, choice in ipairs(choices) do
		table.insert(choice.Kind == "Vehicle" and vehicles or soldiers, place)
		companies = companies or choice.Reserve ~= nil
	end
	if table.getn(vehicles) > 0 then
		local lead = Vehicle_Lead(player)
		local vehicle = GameRandom.Get_Float() < Vehicle_Share(lead) and Choose_Vehicle(player, vehicles, choices, lead)
		if vehicle then
			return vehicle
		end
	end
	if companies then
		return Choose_From_Companies(soldiers, choices)
	end
	return Choose_Soldier(soldiers, choices)
end

-- The middle one of the values above a lowest, 0 when there is none.
local function Usual(soldiers, field, lowest)
	local values = {}
	for _, soldier in ipairs(soldiers) do
		if soldier[field] > lowest then
			table.insert(values, soldier[field])
		end
	end
	table.sort(values)
	return values[math.floor((table.getn(values) + 1) / 2)] or 0
end

function On_Choose_Role(soldier, soldiers)
	if soldier.Launcher then
		return "Rocket"
	end
	if table.getn(soldiers) < 2 then
		return "Trooper"
	end
	local function stands_out(field, times, lowest)
		return soldier[field] > 0 and soldier[field] >= Usual(soldiers, field, lowest) * times
	end
	if stands_out("Range", SCOUT_RANGE, MELEE_RANGE) then
		return "Scout"
	end
	if stands_out("Health", HEAVY_HEALTH, 0) or stands_out("Firepower", HEAVY_FIREPOWER, 0) then
		return "Heavy"
	end
	return "Trooper"
end
