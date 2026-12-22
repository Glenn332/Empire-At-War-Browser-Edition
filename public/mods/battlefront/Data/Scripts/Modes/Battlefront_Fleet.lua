-- What the flights and warships nobody plays do in space. The game describes them and the enemies every one or two
-- seconds; a flight or a group of warships that has nothing to do is sent at an enemy.

-- Flights: seconds without a fight before the next target, and at least this long between two orders. A flight that is
-- still on its way to its target keeps to it for longer.
local FLIGHT_CALM, FLIGHT_AGAIN, FLIGHT_CHASE = 3, 10, 30
-- The same for groups of warships.
local GROUP_CALM, GROUP_AGAIN = 6, 20
-- Warships prefer ships: a station counts as this many times farther away.
local STATION_DISTANCE = 1.8
-- A station farther than this is approached in formation, up to this distance from it.
local APPROACH_BEYOND, APPROACH_TO = 3500, 1200
-- A warship whose target is farther than this turns on an armed enemy this close.
local FAR_TARGET, NEAR_ENEMY = 2500, 1800

local function Distance(a, b)
	return math.sqrt((a.X - b.X) ^ 2 + (a.Y - b.Y) ^ 2)
end

-- The nearest of the targets a test accepts. The test returns how many times farther the target counts, or false.
local function Nearest(from, targets, weigh, reach)
	local best, least = nil, reach or math.huge
	for _, target in ipairs(targets) do
		local weight = weigh(target)
		if weight then
			local distance = Distance(from, target) * weight
			if distance < least then
				best, least = target, distance
			end
		end
	end
	return best
end

local function Any(target)
	return 1
end

local function For_Bombers(target)
	return target.Kind ~= "Fighter" and 1
end

local function For_Fighters(target)
	return (target.Kind == "Fighter" or target.Kind == "Warship") and 1
end

local function For_Warships(target)
	if target.Kind == "Warship" then
		return 1
	end
	return (target.Kind == "Station" or (target.Kind == "Structure" and target.Armed)) and STATION_DISTANCE
end

local function Dangerous_To_Warships(target)
	return (target.Kind == "Warship" or ((target.Kind == "Station" or target.Kind == "Structure") and target.Armed)) and 1
end

function On_Command_Flights(player, flights, targets)
	for _, flight in ipairs(flights) do
		local again = flight.Chasing and FLIGHT_CHASE or FLIGHT_AGAIN
		if not flight.Fighting and flight.Calm >= FLIGHT_CALM and flight.Since_Order >= again then
			local target = Nearest(flight, targets, flight.Bombers and For_Bombers or For_Fighters)
			if not target and not flight.Bombers then
				target = Nearest(flight, targets, Any)
			end
			if target then
				Orders.Attack(flight, target)
			end
		end
	end
end

local function Send_Group(group, targets)
	local target = Nearest(group, targets, For_Warships)
	if not target then
		return
	end
	local distance = Distance(group, target)
	if target.Kind ~= "Warship" and distance > APPROACH_BEYOND then
		local share = (distance - APPROACH_TO) / distance
		Orders.Attack_Move(group, group.X + (target.X - group.X) * share, group.Y + (target.Y - group.Y) * share)
	else
		Orders.Attack(group, target)
	end
end

function On_Command_Warships(player, groups, targets)
	for _, group in ipairs(groups) do
		if not group.Fighting and group.Calm >= GROUP_CALM and group.Since_Order >= GROUP_AGAIN then
			Send_Group(group, targets)
		else
			for _, ship in ipairs(group.Ships) do
				if ship.Target_Distance and ship.Target_Distance > FAR_TARGET then
					local near = Nearest(ship, targets, Dangerous_To_Warships, NEAR_ENEMY)
					if near then
						Orders.Turn_On(ship, near)
					end
				end
			end
		end
	end
end
