-- Optional local camera for the standalone Rojo scene. Q / E turn in 45-degree steps.
local storage = game:GetService("ReplicatedStorage")
local player = game:GetService("Players").LocalPlayer
local data = require(storage:WaitForChild("UltraWorld")).layout
local cfg, unit = data.camera, data.settings.unit
local turn = cfg.turn
game:GetService("UserInputService").InputBegan:Connect(function(input, consumed)
	if consumed then
		return
	end
	if input.KeyCode == Enum.KeyCode.Q then
		turn = (turn + 7) % 8
	end
	if input.KeyCode == Enum.KeyCode.E then
		turn = (turn + 1) % 8
	end
end)
local faded = {}
local emitter
if data.settings.weather ~= "clear" then
	local cloud = Instance.new("Part")
	cloud.Size = Vector3.new(65, 1, 65)
	cloud.Transparency = 1
	cloud.Anchored = true
	cloud.CanQuery = false
	cloud.CanCollide = false
	cloud.CanTouch = false
	cloud.Parent = workspace
	emitter = Instance.new("ParticleEmitter")
	emitter.EmissionDirection = Enum.NormalId.Bottom
	local snow = data.settings.weather == "snow"
	emitter.Size = NumberSequence.new(snow and 0.15 or 0.07)
	emitter.Speed = NumberRange.new(snow and 9 or 58)
	emitter.Lifetime = NumberRange.new(snow and 5 or 1)
	emitter.Rate = 350
	emitter.Parent = cloud
end
game:GetService("RunService"):BindToRenderStep("UltraWorldView", Enum.RenderPriority.Camera.Value + 1, function()
	local camera = workspace.CurrentCamera
	local actor = player.Character
	local target = actor and actor:FindFirstChild("HumanoidRootPart")
	if not camera or not target then
		return
	end
	if emitter then
		emitter.Parent.Position = target.Position + Vector3.new(0, 32, 0)
	end
	camera.CameraType = Enum.CameraType.Scriptable
	camera.FieldOfView = 12
	local height = 480 * unit / cfg.ppu
	local distance = height / (2 * math.tan(math.rad(camera.FieldOfView / 2)))
	local rotation = CFrame.Angles(0, turn * math.pi / 4, 0) * CFrame.Angles(-math.rad(cfg.elevation), 0, 0)
	local localPoint = rotation:PointToObjectSpace(target.Position)
	local snap = unit / cfg.ppu
	if cfg.pixel then
		localPoint =
			Vector3.new(math.round(localPoint.X / snap) * snap, math.round(localPoint.Y / snap) * snap, localPoint.Z)
	end
	camera.CFrame = rotation * CFrame.new(localPoint + Vector3.new(0, 0, distance))
	camera.Focus = CFrame.new(target.Position)
	for part, value in pairs(faded) do
		if part.Parent then
			part.LocalTransparencyModifier = value
		end
	end
	table.clear(faded)
	for _, part in ipairs(camera:GetPartsObscuringTarget({ target.Position }, { actor })) do
		if part:FindFirstAncestor("UltraWorld_" .. tostring(data.settings.seed)) then
			faded[part] = part.LocalTransparencyModifier
			part.LocalTransparencyModifier = 0.75
		end
	end
end)
