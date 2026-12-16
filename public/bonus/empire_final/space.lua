-- The Alliance's last stand in space.
--
-- The game's own script for this battle brings in one stand-in ship after thirty seconds and slows the Death Star.
-- Here the Rebels get what the battle is about: capital ships arriving in waves at the defenders' position. The
-- Death Star is slowed as before when the Empire brought it.

require("PGStoryMode")

function Definitions()

	StoryModeEvents =
	{
		Empire_A04M12_Begin = State_Empire_A04M12_Begin
	}

	wave_1 = {
		"Alliance_Assault_Frigate",
		"Alliance_Assault_Frigate",
		"Nebulon_B_Frigate",
		"Corellian_Corvette",
		"Corellian_Corvette"
	}
	wave_2 = {
		"Calamari_Cruiser",
		"Alliance_Assault_Frigate",
		"Marauder_Missile_Cruiser",
		"Marauder_Missile_Cruiser",
		"Corellian_Gunboat",
		"Corellian_Gunboat"
	}
	wave_3 = {
		"Calamari_Cruiser",
		"Calamari_Cruiser",
		"Alliance_Assault_Frigate",
		"Nebulon_B_Frigate",
		"Nebulon_B_Frigate"
	}

	wave_1_delay = 30
	wave_2_delay = 120
	wave_3_delay = 240

	death_star_speed = 0.20

	reinforce_point = nil
	rebel_player = nil
end

function State_Empire_A04M12_Begin(message)
	if message == OnEnter then
		reinforce_point = Find_Hint("DEFENDING FORCES POSITION")
		rebel_player = Find_Player("Rebel")

		local death_star = Find_First_Object("Death_Star")
		if death_star then
			death_star.Override_Max_Speed(death_star_speed)
		end

		if not reinforce_point or not rebel_player then
			ScriptExit()
		end

		Register_Timer(Spawn_Wave_1, wave_1_delay)
		Register_Timer(Spawn_Wave_2, wave_2_delay)
		Register_Timer(Spawn_Wave_3, wave_3_delay)
	end
end

function Spawn_Wave_1()
	ReinforceList(wave_1, reinforce_point, rebel_player, true, true, true)
	Story_Event("M12_REBEL_WAVE")
end

function Spawn_Wave_2()
	ReinforceList(wave_2, reinforce_point, rebel_player, true, true, true)
	Story_Event("M12_REBEL_WAVE")
end

function Spawn_Wave_3()
	ReinforceList(wave_3, reinforce_point, rebel_player, true, true, true)
	Story_Event("M12_REBEL_FINAL_WAVE")
end

function Story_Mode_Service()
end
