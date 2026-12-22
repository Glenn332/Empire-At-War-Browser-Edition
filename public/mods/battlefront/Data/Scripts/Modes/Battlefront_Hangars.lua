-- Hangars and boarding: which craft a station gets ready, which systems of a ship can be destroyed from the inside and
-- what that does to the ship. How long and how many hits it takes is in Battlefront_Control.

-- How often a craft is on the list for each bay that launches it.
local TURNS = { Fighter = 2, Bomber = 1 }

-- The systems worth a console, the best first, and their names on the screen. A ship has room for three.
local SYSTEMS = {
	{ "HARD_POINT_SHIELD_GENERATOR", "Shields" },
	{ "HARD_POINT_ENGINE", "Propulsion" },
	{ "HARD_POINT_FIGHTER_BAY", "Flight control" },
	{ "HARD_POINT_GRAVITY_WELL", "Gravity well" }
}
local CONSOLES = 3

-- What the loss of its reactor costs a ship that has no systems of its own.
local REACTOR_DAMAGE = 0.25

-- The places of the craft in the order the pads are filled, again from the start at the end of the list.
function On_Stock_Hangar(player, craft)
	local order = {}
	for place, choice in ipairs(craft) do
		for _ = 1, TURNS[choice.Kind] do
			table.insert(order, place)
		end
	end
	return order
end

-- systems is every system of the ship that can be destroyed, with its Kind, its usual Name and the Count of its parts.
function On_Choose_Consoles(ship, systems)
	local consoles, known = {}, {}
	local function add(kind, name)
		if table.getn(consoles) < CONSOLES and not known[kind] then
			known[kind] = true
			table.insert(consoles, { Kind = kind, Name = name })
		end
	end
	for _, wanted in ipairs(SYSTEMS) do
		for _, system in ipairs(systems) do
			if system.Kind == wanted[1] then
				add(system.Kind, wanted[2])
			end
		end
	end
	-- the weapons and whatever else a mod's ships have
	for _, system in ipairs(systems) do
		add(system.Kind, system.Name)
	end
	if table.getn(consoles) == 0 then
		add("Reactor", "Reactor")
	end
	return consoles
end

-- Returns true: the script has done to the ship what the console was worth.
function On_Console_Destroyed(ship, console, player)
	if console.Kind == "Reactor" then
		Boarding.Damage_Hull(ship, REACTOR_DAMAGE)
	else
		Boarding.Destroy_System(ship, console.Kind)
	end
	return true
end
