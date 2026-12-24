-- What Battlefront says on the HUD and the deploy screens. The game draws them and fills in the values in braces.
-- Labels this script does not set keep the words of the game, and HUD.Show_Part hides a part of the HUD.

-- A team is told once when it has this share of its reinforcements left.
local LOW = 0.2

local LAND_TIPS = {
	"Hold a command post to spawn there and to heal and restock.",
	"Heroes unlock every {points} points - captures and kills both count.",
	"Troopers can hold the grenade key to see where a thermal detonator lands.",
	"Rocket troopers lock onto vehicles while aiming down the sights.",
	"Spawn on a squad leader who is out of combat to join the push.",
	"Empty friendly vehicles appear on this screen and spawn you in the driver seat.",
	"Bolts that pass close by suppress soldiers - keep the pressure on.",
	"Press the view key in a vehicle for the cockpit or gun view."
}

local SPACE_TIPS = {
	"target an enemy with T or Tab, then follow the lead pip - the aim pulls onto it for the last bit.",
	"hold Space in a fighter to drift and swing the nose round without losing speed.",
	"the arrow keys route power between engines, weapons and shields; tap twice for all.",
	"as a captain, Shift with A or D rolls the ship to bring other batteries to bear.",
	"as a captain, V fires every weapon that bears at once.",
	"G sends your wingmen or nearby ships after your target.",
	"leaving the battle area starts a {seconds} second countdown."
}

-- The kinds of cards in their order on the screen, each with its heading. The land screen shows no headings.
local LAND_SECTIONS = { { "Soldier" }, { "Vehicle" }, { "Hero" } }
local SPACE_SECTIONS = {
	{ "Hangar", "Hangar" },
	{ "Hero", "Heroes" },
	{ "Fighter", "Fighters" },
	{ "Bomber", "Bombers" },
	{ "Transport", "Transports" },
	{ "Corvette", "Corvettes" },
	{ "Frigate", "Frigates" },
	{ "Capital", "Capital ships" },
	{ "Super", "Super capitals" },
	{ "Gunner", "Gunner seats" }
}

local function Set_Land_Screens()
	HUD.Set_Label("Objective", "Conquest - capture and hold the command posts")
	HUD.Set_Label("Hero_Unlocked", "Hero unlocked - choose one at your next deploy")
	Deploy.Set_Label("Cards", "Soldier")
	Deploy.Set_Label("Map_Hint", "Click a reinforcement point you hold to spawn there")
	Deploy.Set_Tips(LAND_TIPS)
	Deploy.Set_Sections(LAND_SECTIONS)
	Deploy.Describe("Soldier", "Infantry")
	Deploy.Describe("Trooper", "Trooper - rifle and thermal detonators")
	Deploy.Describe("Rocket", "Rocket trooper - lock-on launcher, strong against vehicles")
	Deploy.Describe("Scout", "Scout - long rifle with a zoom scope")
	Deploy.Describe("Heavy", "Heavy - big heat sink for long bursts")
	Deploy.Describe("Vehicle", "Vehicle - spawn in the driver seat")
	Deploy.Describe("Hero", "Hero - health drains over time and kills restore it")
	Deploy.Describe("Hero_In_Field", "Hero - takes over the hero where it stands, health drains over time and kills restore it")
end

local function Set_Space_Screens()
	HUD.Set_Label("Mode_Name", "Battlefront")
	HUD.Set_Label("Objective", "Objective: destroy the enemy fleet")
	HUD.Set_Label("Objective_Station", "Objective: destroy the enemy fleet and its space station")
	Deploy.Set_Label("Map_Hint", "Click one of your ships on the map, or pick a craft on the right")
	Deploy.Set_Label("Ready", "Press Enter or Launch")
	Deploy.Set_Label("Empty", "None of your ships is ready.\nMore launch from your station and arrive by hyperspace - one will be ready soon.")
	-- the last tip names the time a pilot has to turn back (Battlefront_Control)
	local last = table.getn(SPACE_TIPS)
	SPACE_TIPS[last] = string.gsub(SPACE_TIPS[last], "{seconds}", string.format("%d", Control.Get_Rule("Leave_Area_Time")))
	Deploy.Set_Tips(SPACE_TIPS)
	Deploy.Set_Sections(SPACE_SECTIONS)
	if Battle.Is_Conquest() then
		-- Here the numbers are the ships and craft that are left.
		HUD.Set_Label("Reinforcements", "Fleet strength")
		Deploy.Set_Label("Amount", "{amount} craft left")
	end
end

function Set_Screens()
	HUD.Set_Label("Reinforcements", "Tickets")
	Deploy.Set_Label("Amount", "{amount} tickets")
	Deploy.Set_Label("No_Reinforcements", "No tickets left")
	if Battle.Is_Land() then
		Set_Land_Screens()
	else
		Set_Space_Screens()
	end
end

function Warn_Low(teams)
	for _, player in pairs(teams) do
		local id, start = player.Get_ID(), Reinforcements.Get_Start(player)
		if not Warned[id] and start > 0 and Reinforcements.Get(player) <= start * LOW then
			Warned[id] = true
			HUD.Announce("Our reinforcements are running low", { Player = player, Tone = "Bad" })
			for _, other in pairs(teams) do
				if other ~= player then
					HUD.Announce("Enemy reinforcements are running low", { Player = other, Tone = "Good" })
				end
			end
		end
	end
end
