-- The Empire campaign's Act IV, with the Alliance's last stand.
--
-- The act's own script watches the last five Rebel planets and, once four have fallen, makes the fifth the place of
-- the end game battle. This one does the same and also gathers the Alliance there: Mon Mothma and a last fleet, so
-- the battle the act stages has a fleet to be fought against.

require("PGStoryMode")

function Definitions()

	StoryModeEvents =
	{
		Empire_ActIV_Mission_Twelve_01 = State_Empire_ActIV_Mission_Twelve_01
	}

	last_fleet = {
		"Home_One",
		"Calamari_Cruiser",
		"Calamari_Cruiser",
		"Alliance_Assault_Frigate",
		"Alliance_Assault_Frigate",
		"Nebulon_B_Frigate",
		"Nebulon_B_Frigate",
		"Corellian_Corvette",
		"Corellian_Corvette",
		"Corellian_Gunboat",
		"Corellian_Gunboat"
	}

	planet_table = nil
	planet_names = nil
	empire_player = nil
	rebel_player = nil
	event = nil
end

function State_Empire_ActIV_Mission_Twelve_01(message)
	if message == OnEnter then
		local yavin = FindPlanet("Yavin")
		local alzoc3 = FindPlanet("AlzocIII")
		local shola = FindPlanet("Shola")
		local hoth = FindPlanet("Hoth")
		local polus = FindPlanet("Polus")
		empire_player = Find_Player("Empire")
		rebel_player = Find_Player("Rebel")

		local plot = Get_Story_Plot("Story_Campaign_Empire_Act_IV.xml")
		if plot then
			event = plot.Get_Event("Empire_ActIV_Mission_Twelve_Stage_End_Game")
		end

		if yavin and alzoc3 and shola and hoth and polus and empire_player and rebel_player and event then
			planet_table = {[yavin] = false,
							[alzoc3] = false,
							[shola] = false,
							[hoth] = false,
							[polus] = false}
			planet_names = {[yavin] = "YAVIN",
							[alzoc3] = "ALZOCIII",
							[shola] = "SHOLA",
							[hoth] = "HOTH",
							[polus] = "POLUS"}
		end
	end
end

function Story_Mode_Service()
	if not planet_table then
		return
	end

	-- A planet counts once it has ever been conquered, also when the Empire lost it again later.
	local conquered_count = 0
	local unconquered_planet = nil
	for planet, was_conquered in pairs(planet_table) do
		if was_conquered then
			conquered_count = conquered_count + 1
		elseif planet.Get_Owner() == empire_player then
			planet_table[planet] = true
			conquered_count = conquered_count + 1
		else
			unconquered_planet = planet
		end
	end

	if conquered_count == 4 and unconquered_planet then
		planet_table = nil
		Gather_Alliance(unconquered_planet)
		event.Set_Event_Parameter(1, unconquered_planet)
		-- the act's plot has one event per planet that makes the battle there one to be fought
		Story_Event("M12_LAST_STAND_AT_" .. planet_names[unconquered_planet])
		Story_Event("TRIGGER_MISSION_12_END_GAME")
		ScriptExit()
	end
end

function Gather_Alliance(planet)
	-- Mon Mothma leaves wherever she is and joins the defenders.
	local mothma = Find_First_Object("Mon_Mothma")
	if mothma then
		mothma.Despawn()
	end
	local mothma_type = Find_Object_Type("Mon_Mothma_Team")
	if mothma_type then
		Spawn_Unit(mothma_type, planet, rebel_player)
	end

	-- Home One only where Ackbar has not been lost already.
	for i, name in pairs(last_fleet) do
		local ship_type = Find_Object_Type(name)
		if ship_type and not (name == "Home_One" and Find_First_Object("Home_One")) then
			Spawn_Unit(ship_type, planet, rebel_player)
		end
	end
end
