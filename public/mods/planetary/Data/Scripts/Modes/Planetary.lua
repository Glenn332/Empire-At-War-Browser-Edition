-- Planetary: the land and the space battle of one planet, fought at the same time.
--
-- The game runs both battles, flies the troops down and moves the camera. This script holds the rules: it is told when a
-- front has a winner and says what that means for the other one. The same rules serve the command view and Battlefront.

require("Modes/Planetary_Conquest")
require("Modes/Planetary_Skirmish")

function On_Front_Decided(front, winner)
	if Fronts.Is_Conquest() then
		Conquest_Front_Decided(front, winner)
	else
		Skirmish_Front_Decided(front, winner)
	end
end
