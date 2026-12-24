-- How Battlefront plays for the people in it: waiting after a loss, damage, healing, ammunition, speed and points.
-- The game reads these numbers while it moves and aims the unit. Control.Set_Rule can change them at any time, and
-- Control.Allow("Vehicle", false) keeps people out of a seat: Take_Over (units picked on the map), Vehicle, Gunner,
-- Building, Fighter, Warship, Ship_Hangar (landing inside a ship) or Boarding (going further in).

local LAND_RULES = {
	Respawn_Delay = 5, -- seconds until the next deploy

	-- People hit a little harder than the AI, and a hit on the head counts for more.
	Player_Damage = 1.15,
	Headshot_Damage = 1.5,
	-- Hits that kill a soldier who is no hero: from a blaster, in melee, and from a vehicle or turret.
	Soldier_Hits = 10,
	Melee_Hits = 3,
	Vehicle_Hits = 4,

	-- Every soldier heals this share of its health a second: after so many seconds without a hit, or at a command post.
	Heal_Delay = 5,
	Heal_Rate = 0.05,
	Post_Heal_Rate = 0.12,

	-- Seconds of fire until a blaster overheats, and how much of that heat it loses in a second.
	Fire_Time = 3.5,
	Cooling = 0.55,
	-- Rockets in a launcher; reloading fills it, a command post gives them back one by one.
	Rockets = 6,
	Rocket_Reload = 3,
	Rocket_Refill = 2.5,
	Grenades = 2,
	Grenade_Refill = 6,

	-- Times the soldier's own speed.
	Sprint_Speed = 1.7,
	Aim_Speed = 0.55,
	Hip_Speed = 0.9,
	Dodge_Delay = 1.4
}

local SPACE_RULES = {
	Respawn_Delay = 3.8,

	-- What a craft a person flies takes of the damage, and more of it from another fighter.
	Fighter_Damage_Taken = 0.45,
	Ship_Damage_Taken = 0.7,
	Dogfight_Damage_Taken = 2,

	Volley_Delay = 22,
	Leave_Area_Time = 10, -- seconds to turn back at the edge of the battle

	-- A station's hangar: seconds between launches and before the first. This many pads wait for people.
	Launch_Delay = 15,
	First_Launch = 3,
	Pads_Kept = 2,

	-- Inside a boarded ship: the blaster hits a console and a guard take, and the hits a detonator counts for.
	Console_Hits = 8,
	Detonator_Console_Hits = 5,
	Guard_Hits = 3,
	Guard_Fire_Delay = 1.35,
	-- What a hit takes from a boarder, who has 100 health: from a guard, another player and a detonator.
	Guard_Damage = 12,
	Boarder_Damage = 25,
	Detonator_Damage = 65,
	Detonators = 2
}

-- A fighter can fly over the land battle too, so its boost, countermeasures and guns belong to both. Drain
-- and refill are shares of the boost meter a second.
local FLIGHT_RULES = {
	Boost_Speed = 1.75,
	Boost_Drain = 0.34,
	Boost_Refill = 0.13,
	Countermeasure_Delay = 16,

	-- Turrets and rear guns aim and fire by themselves, ion guns keep the fire rate of their hardpoint, and Z and N pick
	-- which guns and launchers fire. 0 puts every gun on the trigger, as fast as lasers.
	Self_Aimed_Guns = 1,
	Ion_Fire_Rate = 1,
	Weapon_Choice = 1
}

-- The points of a hero (Set_Hero_Rules) are counted from these.
local LAND_POINTS = { Soldier = 100, Vehicle = 250, Capture = 200 }
local SPACE_POINTS = {
	Fighter = 100,
	Bomber = 120,
	Transport = 150,
	Corvette = 300,
	Frigate = 600,
	Capital = 1200,
	Super = 3000,
	Structure = 800
}

local function Set_Rules(rules)
	for name, value in pairs(rules) do
		Control.Set_Rule(name, value)
	end
end

function Set_Control_Rules()
	Set_Rules(FLIGHT_RULES)
	Set_Rules(Battle.Is_Land() and LAND_RULES or SPACE_RULES)
	for kind, points in pairs(Battle.Is_Land() and LAND_POINTS or SPACE_POINTS) do
		Control.Set_Points(kind, points)
	end
end
