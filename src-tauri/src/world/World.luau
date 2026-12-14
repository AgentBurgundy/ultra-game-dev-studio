-- Reusable ModuleScript. All dimensions in the layout are world units, Y up.
local storage = game:GetService("ReplicatedStorage")
local world = require(script:WaitForChild("Layout"))
local M = { layout = world }
local unit = world.settings.unit

local function block(parent, frame, b, solid)
	local part = Instance.new("Part")
	part.Anchored = true
	part.Size = Vector3.new(b.w, b.h, b.d) * unit
	part.CFrame = frame * CFrame.new(b.x * unit, b.y * unit, b.z * unit)
	part.Color = Color3.fromHex(b.color)
	part.Material = b.glow and Enum.Material.Neon or Enum.Material.SmoothPlastic
	part.CanCollide = solid
	part.CanTouch = false
	part.Parent = parent
	return part
end

function M.build(parent, templates)
	templates = templates or storage:FindFirstChild("UltraWorldModels")
	local root = Instance.new("Model")
	root.Name = "UltraWorld_" .. tostring(world.settings.seed)
	local assets, missing = {}, {}
	for _, asset in ipairs(world.assets) do
		assets[asset.id] = asset
	end
	for _, p in ipairs(world.items) do
		local frame = CFrame.new(p.x * unit, p.y * unit, p.z * unit) * CFrame.Angles(0, p.turn * math.pi / 4, 0)
		local model = Instance.new("Model")
		model.Name = p.key
		model:SetAttribute("AssetId", p.id)
		model:SetAttribute("Kind", p.kind)
		model.Parent = root
		local asset = assets[p.id]
		local template = templates and asset and templates:FindFirstChild(p.id)
		if template and (template:IsA("Model") or template:IsA("BasePart")) then
			local clone = template:Clone()
			clone:PivotTo(frame)
			clone.Parent = model
		elseif asset then
			missing[p.id] = true
			model:SetAttribute("Fallback", true)
			for _, b in ipairs(asset.boxes) do
				block(model, frame, b, false)
			end
			if p.solid or asset.walkable then
				local h = asset.walkable and 0.06 or p.h
				local collider = block(
					model,
					frame,
					{ x = 0, y = asset.walkable and -h / 2 or h / 2, z = 0, w = p.w, h = h, d = p.d, color = "#ffffff" },
					true
				)
				collider.Transparency = 1
				collider.Name = "Footprint"
			end
		else
			for _, b in ipairs(p.parts) do
				block(model, frame, b, p.solid or p.kind == "floor")
			end
		end
		if asset then
			for _, id in ipairs(asset.gear or {}) do
				local garment = templates and templates:FindFirstChild(id)
				if garment and (garment:IsA("Model") or garment:IsA("BasePart")) then
					local layer = garment:Clone()
					layer:PivotTo(frame)
					layer.Parent = model
				elseif assets[id] then
					missing[id] = true
					for _, b in ipairs(assets[id].boxes) do
						block(model, frame, b, false)
					end
				end
			end
		end
		if p.id == "lamppost_a" and world.settings.time ~= "day" then
			local bulb = block(
				model,
				frame,
				{ x = 0, y = 2.95, z = 0, w = 0.12, h = 0.15, d = 0.12, color = "#ffbf70", glow = true },
				false
			)
			local light = Instance.new("PointLight")
			light.Color = bulb.Color
			light.Range = 7 * unit
			light.Parent = bulb
		end
	end
	for _, marker in ipairs(world.markers) do
		local point = Instance.new(marker.name == "Spawn" and "SpawnLocation" or "Part")
		point.Anchored = true
		point.CanCollide = false
		point.Transparency = 1
		point.Size = Vector3.new(3, 0.1, 3)
		point.Position = Vector3.new(marker.x * unit, 0.08, marker.z * unit)
		point.Name = marker.name
		point.Parent = root
	end
	root.Parent = parent
	return root, missing
end

function M.attach(part, socket, object)
	local a = socket.at
	local f = socket.facing
	local transform = CFrame.new(a[1] * unit, a[2] * unit, a[3] * unit) * CFrame.Angles(0, math.atan2(f[1], f[3]), 0)
	object:PivotTo(part.CFrame * transform)
end

-- Pass a user-owned AnimationTrack. Feature timing follows the actual playback clock.
function M.play(track, clip, studsPerSecond, onBeat)
	local speed = clip.speed > 0 and math.max(0, studsPerSecond) / (unit * clip.speed) or 1
	track.Looped = clip.loop
	track:Play(0.12, 1, speed)
	local last = -1
	local connection
	connection = game:GetService("RunService").Heartbeat:Connect(function()
		local now = track.TimePosition
		local finished = not track.IsPlaying
		if finished and not clip.loop then
			now = clip.duration
		end
		for _, event in ipairs(clip.events) do
			if
				(now < last and clip.loop and (event.time > last or event.time <= now))
				or (event.time > last and event.time <= now)
			then
				if onBeat then
					onBeat(event.name)
				end
			end
		end
		last = now
		if finished then
			connection:Disconnect()
		end
	end)
	return connection
end
return M
