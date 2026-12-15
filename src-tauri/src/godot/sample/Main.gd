extends Node2D

# Signal Run • tune this value and replay the same jump at 60 Hz.
const AIR_TICKS := 42
const GRAVITY := 1800.0
const GROUND := 400.0
const X := 174.0
const GATES := [456, 846, 1236]
var tick := 0
var height := 0.0
var speed := 0.0
var cleared := 0
var finished := ""
var takeoff := 0
var replay := ""
var report_path := ""

func _ready() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size() != 3 or args[0] != "--studio-replay":
        return
    if args[1].length() != 16 or not args[1].is_valid_hex_number(false):
        get_tree().quit(2)
        return
    replay = args[1]
    var folder := OS.get_executable_path().get_base_dir()
    if args[2] == "scene":
        folder = ProjectSettings.globalize_path("res://Builds/Godot/" + replay)
    report_path = folder.path_join("replay.json")

func _physics_process(delta: float) -> void:
    if not finished.is_empty():
        if Input.is_action_just_pressed("ui_accept"):
            get_tree().reload_current_scene()
        return
    tick += 1
    if not replay.is_empty():
        if tick == 40:
            Input.action_press("ui_accept")
        elif tick == 41:
            Input.action_release("ui_accept")
    if Input.is_action_just_pressed("ui_accept") and height <= 0.0:
        takeoff = tick
        speed = GRAVITY * AIR_TICKS / 120.0
    height = maxf(0.0, height + speed * delta)
    if height < 0.001:
        height = 0.0
    speed = speed - GRAVITY * delta if height > 0.0 else 0.0
    cleared = 0
    for gate in GATES:
        var left: float = gate - tick * 5
        if left + 34.0 < X - 12:
            cleared += 1
        elif left <= X + 12 and height < 44:
            finished = "SIGNAL LOST"
    if cleared == GATES.size():
        finished = "ROUTE COMPLETE"
    if not replay.is_empty():
        if not finished.is_empty() or tick > 180:
            get_tree().quit(3)
        elif takeoff > 0 and height <= 0.0:
            var report := FileAccess.open(report_path, FileAccess.WRITE)
            if report == null:
                get_tree().quit(4)
                return
            report.store_string(JSON.stringify({"ticket": replay, "jump": takeoff, "landing": tick, "cleared": cleared > 0}))
            report.close()
            get_tree().quit(0 if cleared > 0 else 5)
    queue_redraw()

func label(text: String, x: float, y: float, size: int, color: Color = Color.WHITE) -> void:
    draw_string(ThemeDB.fallback_font, Vector2(x,y), text, HORIZONTAL_ALIGNMENT_LEFT, -1, size, color)

func _draw() -> void:
    var mint := Color("5cf7d1")
    var gold := Color("ffbf70")
    var dark := Color("121629")
    for j in range(32):
        draw_rect(Rect2(0,j*13,960,13), Color("172054").lerp(Color("f27587"), j / 32.0))
    draw_circle(Vector2(678,204), 84, gold)
    for j in range(6):
        draw_line(Vector2(585,214+j*14),Vector2(770,214+j*14),Color("c26287"),3+j)
    for layer in range(2):
        for j in range(21):
            var bx: int = (j * 61 - tick * (layer+1) + 1260) % 1260 - 85
            var by: int = 192 + (j*79+layer*13)%122 + layer*70
            draw_rect(Rect2(bx,by,58,400-by), Color("432d64") if layer == 0 else Color("292545"))
            for k in range(4):
                var pos := Vector2(bx+8+10*k,by+10)
                draw_line(pos,pos+Vector2(0,14),Color("986494"),4)
    draw_rect(Rect2(0,GROUND,960,140),dark)
    draw_line(Vector2(0,GROUND),Vector2(960,GROUND),mint,4)
    for j in range(22):
        var bx: int = (j*52-tick*5+2288)%1144-56
        draw_line(Vector2(bx,412), Vector2(bx-10,428), Color("2d3756"),5)
    for gate in GATES:
        var gx: float = gate - tick * 5
        draw_rect(Rect2(gx,GROUND-44,34,44),Color("6a284c"))
        draw_rect(Rect2(gx,GROUND-44,34,44),gold,false,3)
        draw_line(Vector2(gx+7,389),Vector2(gx+27,367),gold,5)
    var feet := Vector2(X,GROUND-height)
    var stride := 10.0 * sin(tick*0.42) if height <= 0 else 11.0
    for side in [-1,1]:
        draw_line(feet+Vector2(0,-20),feet+Vector2(stride*side,-3),mint,7)
    draw_rect(Rect2(feet+Vector2(-10,-42),Vector2(23,26)),mint)
    draw_circle(feet+Vector2(7,-48),14,dark)
    draw_line(feet+Vector2(4,-49),feet+Vector2(22,-49),mint,6)
    draw_line(feet+Vector2(-5,-39),feet+Vector2(-53,-32+sin(tick*0.24)*6),Color("ff578f"),7)
    label("SIGNAL RUN",32,52,25)
    label("%d / 3  GATES" % cleared,778,52,21,mint)
    label("SPACE   /   Jump",32,498,22)
    label("Air time   %d ticks" % AIR_TICKS,724,498,18,mint)
    if not finished.is_empty():
        draw_rect(Rect2(252,162,456,134),dark)
        label(finished,300,224,31,mint if cleared == 3 else gold)
        label("SPACE   /   Retry",300,266,20)
