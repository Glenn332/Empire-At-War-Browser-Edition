-- Galactic Conquest: the surface decides who owns the planet, and space decides whose fleet stays in orbit.

-- What each side reads when one front is decided and the other goes on. The first line of a pair is the attacker's.
-- Good_For names the side it is good news for.
local NEWS = {
	Orbit_Taken = { Good_For = "attacker",
		"Orbit is ours. Take the surface.",
		"The enemy holds orbit. Hold the surface." },
	Orbit_Held = { Good_For = "defender",
		"Orbit lost. No further reinforcements or air support.",
		"Orbit is held." },
	Surface_Taken = { Good_For = "attacker",
		"The planet is ours. Win in space to secure orbit.",
		"The surface is lost. Hold orbit." },
	Surface_Held = { Good_For = "defender",
		"The invasion is beaten back. Win in space to hold orbit.",
		"The surface is held." },
}

-- How the whole battle can end. Won holds whether the attacker and the defender count it as a victory: a planet taken
-- under a blockade is a victory for the invader, and a planet held without its orbit is one for both.
local ENDINGS = {
	Destroyed_By_Attacker = { Good_For = "defender", Won = { true, false },
		News = { "The planet has been destroyed.", "The planet has been destroyed." },
		Title = { "Planet destroyed", "Planet destroyed" } },
	Destroyed_By_Defender = { Good_For = "defender", Won = { false, true },
		News = { "The planet has been destroyed.", "The planet has been destroyed." },
		Title = { "Planet destroyed", "Planet destroyed" } },
	Planet_Taken = { Good_For = "attacker", Won = { true, false },
		News = { "The planet is ours.", "The planet has fallen." },
		Title = { "Victory: planet taken", "Defeat: planet lost" } },
	Planet_Held = { Good_For = "attacker", Won = { true, true },
		News = { "Orbit is ours, but the planet holds.", "The planet holds." },
		Title = { "Space victory · Invasion repelled", "Planet held · Orbit lost" } },
	Orbit_Only = { Good_For = "attacker", Won = { true, true },
		News = { "Orbit is ours.", "Orbit is lost, but the planet holds." },
		Title = { "Victory: orbit taken", "Orbit lost, planet held" } },
	Blockaded = { Good_For = "attacker", Won = { true, false },
		News = { "Planet captured under blockade.", "Planet lost. We still hold orbit." },
		Title = { "Planet captured · Enemy blockade", "Planet lost · Orbit held" } },
	Invasion_Failed = { Good_For = "defender", Won = { false, true },
		News = { "The invasion has failed.", "The invasion has failed." },
		Title = { "Defeat: space battle lost", "Victory: orbit held" } },
}

local function Holds(front, player)
	return Fronts.Get_Winner(front) == player
end

local function Tell(news, lines)
	local attacker, defender = Fronts.Get_Attacker(), Fronts.Get_Defender()
	Battle.Message(lines[1], attacker, news.Good_For == "attacker")
	Battle.Message(lines[2], defender, news.Good_For == "defender")
end

local function Ending()
	local attacker = Fronts.Get_Attacker()
	local orbit, planet = Holds("Space", attacker), Holds("Land", attacker)
	if Fronts.Is_Planet_Destroyed() then
		return orbit and ENDINGS.Destroyed_By_Attacker or ENDINGS.Destroyed_By_Defender
	end
	if planet then
		return orbit and ENDINGS.Planet_Taken or ENDINGS.Blockaded
	end
	if not orbit then
		return ENDINGS.Invasion_Failed
	end
	return Fronts.Has_Landing_Force() and ENDINGS.Planet_Held or ENDINGS.Orbit_Only
end

local function End_Battle()
	local ending = Ending()
	Tell(ending, ending.News)
	Fronts.Set_Result(Fronts.Get_Attacker(), ending.Won[1], ending.Title[1])
	Fronts.Set_Result(Fronts.Get_Defender(), ending.Won[2], ending.Title[2])
	Battle.End_Battle(Fronts.Get_Winner("Land"))
end

local function Space_Decided(attacker, defender)
	-- Only the side that holds orbit can bring troops down or take them out again.
	local taken = Holds("Space", attacker)
	Fronts.Set_Landings(attacker, taken)
	Fronts.Set_Retreat(attacker, taken)
	Fronts.Set_Retreat(defender, not taken)
	-- Nobody can take a planet that is gone, or one no troops came for.
	if Fronts.Is_Planet_Destroyed() or not (Fronts.Get_Winner("Land") or Fronts.Has_Landing_Force()) then
		Fronts.Set_Winner("Land", defender)
	end
	return taken and NEWS.Orbit_Taken or NEWS.Orbit_Held
end

local function Land_Decided(attacker, defender)
	if not Fronts.Has_Landing_Force() then
		Fronts.Set_Winner("Land", defender)
		return nil
	end
	return Holds("Land", attacker) and NEWS.Surface_Taken or NEWS.Surface_Held
end

function Conquest_Front_Decided(front, winner)
	local attacker, defender = Fronts.Get_Attacker(), Fronts.Get_Defender()
	local news
	if front == "Space" then
		news = Space_Decided(attacker, defender)
	else
		news = Land_Decided(attacker, defender)
	end
	if Fronts.Get_Winner("Land") and Fronts.Get_Winner("Space") then
		End_Battle()
	elseif news then
		Tell(news, news)
	end
end
