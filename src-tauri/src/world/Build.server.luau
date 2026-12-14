local world = require(game:GetService("ReplicatedStorage"):WaitForChild("UltraWorld"))
local _, proxies = world.build(workspace)
for name in pairs(proxies) do
	warn(
		"Using generated Parts for "
			.. name
			.. ". Supply ReplicatedStorage.UltraWorldModels."
			.. name
			.. " for the original."
	)
end
local settings = world.layout.settings
local lighting = game:GetService("Lighting")
lighting.ClockTime = ({ day = 13, sunset = 17.6, night = 21 })[settings.time]
lighting.Brightness = world.layout.ambient * 2
lighting.OutdoorAmbient = Color3.fromHex(world.layout.sky):Lerp(Color3.new(0, 0, 0), 0.55)
