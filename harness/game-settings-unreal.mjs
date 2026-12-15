import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,existsSync,unlinkSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {unrealSettingsSource as source} from '../ui/src/gameDefaultsUnreal.ts';

test('Unreal starter uses the native HUD, real display enumeration and explicit pause-safe controls',()=>{
  assert.doesNotMatch(source,/UCLASS\(|GENERATED_BODY|#include .*\.generated\.h|FSlateApplication|GetDeltaSeconds|GetTimeSeconds/);
  for(const token of ['Settings.Open(false)','Settings.Open(true)','C->ClipX','C->ClipY','K2_TextSize','K2_DrawText',
    'GetSupportedFullscreenResolutions','GetConvenientWindowedResolutions','FPlatformTime::Seconds() + 15.0',
    'WasInputKeyJustPressed','Gamepad_DPad_Left','Gamepad_FaceButton_Right','Unsupported resolution','OnPreferencesChanged'])
    assert.ok(source.includes(token),token);
  const apply=source.slice(source.indexOf('void Apply()'),source.indexOf('void Adjust('));
  assert.ok(apply.indexOf('SetPending(true)')>=0&&apply.indexOf('SetPending(true)')<apply.indexOf('RequestResolutionChange'));
  assert.doesNotMatch(apply,/SetScreenResolution|ConfirmVideoMode|SaveSettings/);
  assert.match(source,/void Draw\(UCanvas\* C\)\s*\{\s*Tick\(\);/);
});

// Exercise the exported C++ state machine with a deterministic clock and a
// simulated display. No editor, desktop resolution or player files are touched.
test('Unreal menu keeps, cancels, times out, survives interrupted previews and handles display refusal',t=>{
  const windows=process.platform==='win32';
  const cwd=mkdtempSync(join(tmpdir(),'ultra-settings-test-'));
  t.after(()=>{
    for(const name of ['check.cpp','check.exe','check.obj']){
      const file=join(cwd,name);
      if(existsSync(file))unlinkSync(file);
    }
    rmdirSync(cwd);
  });
  const code=source.slice(source.indexOf('class FUltraGameSettings final'),source.indexOf('    void Poll('));
  writeFileSync(join(cwd,'check.cpp'),engine+code+'void FirstFrame(FIntPoint P){ObserveViewport(P);} };\n'+verify);
  const options={cwd,encoding:'utf8',windowsHide:true,timeout:60000};
  const args=['/nologo','/EHsc','/std:c++20','/Fe:check.exe','/Fo:check.obj','check.cpp'];
  let build=windows?spawnSync('cl.exe',args,options):spawnSync('c++',['-std=c++20','check.cpp','-o','check.exe'],options);
  if(windows&&build.error?.code==='ENOENT'){
    const vcvars=join(process.env.ProgramFiles||'C:\\Program Files','Microsoft Visual Studio','2022','Community','VC','Auxiliary','Build','vcvars64.bat');
    if(existsSync(vcvars))build=spawnSync('cmd.exe',['/d','/s','/c','call "%ULTRA_SETTINGS_VCVARS%" >nul && cl.exe '+args.join(' ')],
      {...options,windowsVerbatimArguments:true,env:{...process.env,ULTRA_SETTINGS_VCVARS:vcvars}});
  }
  if(build.error?.code==='ENOENT')return t.skip('C++20 compiler unavailable');
  if(build.error)throw build.error;
  assert.equal(build.status,0,build.stdout+build.stderr);
  const run=spawnSync(join(cwd,'check.exe'),[],options);
  if(run.error)throw run.error;
  assert.equal(run.status,0,run.stdout+run.stderr);
});

const engine=String.raw`
#include <algorithm>
#include <cstdio>
#include <functional>
#include <map>
#include <string>
#include <vector>
#define TEXT(x) x
using uint8=unsigned char; using int32=int; using TCHAR=char;
template<class T> using TFunction=std::function<T>;
constexpr int INDEX_NONE=-1;
struct FString:std::string { using std::string::operator=; void Reset(){clear();} };
struct FIntPoint { int X,Y; static const FIntPoint ZeroValue; bool operator==(const FIntPoint&) const=default; };
const FIntPoint FIntPoint::ZeroValue{0,0};
template<class T>struct TArray:std::vector<T>{
  void Reset(){this->clear();} void Add(T value){this->push_back(value);}
  int IndexOfByKey(T value)const{auto it=std::find(this->begin(),this->end(),value);return it==this->end()?-1:int(it-this->begin());}
  bool Contains(T value) const{return IndexOfByKey(value)!=-1;}
  void AddUnique(T value){if(!Contains(value))Add(value);}
  void Sort(auto less){std::sort(this->begin(),this->end(),less);}
  bool IsEmpty()const{return this->empty();} int Num()const{return int(this->size());}
  T Last()const{return this->back();}
};
namespace FMath{int Min(int a,int b){return std::min(a,b);} int Max(int a,int b){return std::max(a,b);} int Clamp(int n,int a,int b){return std::clamp(n,a,b);}}
namespace FPlatformProperties{bool HasFixedResolution(){return false;}}
double now=0;
namespace FPlatformTime{double Seconds(){return now;}}
namespace EWindowMode{enum Type{Windowed,WindowedFullscreen,Fullscreen};}
struct {EWindowMode::Type WindowMode=EWindowMode::Windowed;} GSystemResolution;
using FKey=int;
namespace EKeys{enum {Up,Down,Left,Right,Enter,Escape,Gamepad_DPad_Up,Gamepad_DPad_Down,Gamepad_DPad_Left,
 Gamepad_DPad_Right,Gamepad_FaceButton_Bottom,Gamepad_FaceButton_Right};}
struct FAudioDeviceHandle{
 void Reset(){} bool IsValid(){return true;} FAudioDeviceHandle* operator->(){return this;}
 void SetTransientPrimaryVolume(float){}
};
bool overrideArgs=false;
namespace FCommandLine{const char* Get(){return "";}}
namespace FParse{
 bool Param(const char*,const char* key){return overrideArgs&&std::string(key)=="windowed";}
 bool Value(const char*,const char*,int&){return false;}
}
struct FViewport{
 FIntPoint Size{1280,720};
 EWindowMode::Type Mode=EWindowMode::Windowed;
 FIntPoint GetSizeXY(){return Size;}
 EWindowMode::Type GetWindowMode(){return Mode;}
} view;
struct UGameViewportClient{FViewport* Viewport=&view;} client;
struct UWorld{
 bool IsPlayInEditor(){return false;}
 FAudioDeviceHandle GetAudioDevice(){return {};}
 UGameViewportClient* GetGameViewport(){return &client;}
};
int GGameUserSettingsIni=0;
struct Config{
 std::map<std::string,int> saved;
 void SetBool(const char*,const char* key,bool value,int){saved[key]=value;}
 void SetInt(const char*,const char* key,int value,int){saved[key]=value;}
 void GetBool(const char*,const char* key,bool& value,int){if(saved.count(key))value=saved[key]!=0;}
 void GetInt(const char*,const char* key,int& value,int){if(saved.count(key))value=saved[key];}
 void Flush(bool,int){}
} config,*GConfig=&config;
namespace UKismetSystemLibrary{
 bool GetSupportedFullscreenResolutions(TArray<FIntPoint>& sizes){sizes.Add({1600,900});sizes.Add({1920,1080});return true;}
 bool GetConvenientWindowedResolutions(TArray<FIntPoint>& sizes){sizes.Add({800,600});return true;}
}
using namespace EWindowMode;
bool refused=false;
Type actualMode=Windowed;
FIntPoint actualSize{1280,720};
struct UGameUserSettings{
 Type mode=Windowed; FIntPoint size=actualSize; bool sync=false; int quality=1, saves=0;
 static UGameUserSettings* GetGameUserSettings(){static UGameUserSettings data;return &data;}
 static void RequestResolutionChange(int x,int y,Type m,bool){if(!refused){actualSize={x,y};actualMode=m;}}
 FIntPoint GetDesktopResolution(){return {1920,1080};} FIntPoint GetScreenResolution(){return size;}
 Type GetFullscreenMode(){return mode;} void SetScreenResolution(FIntPoint value){size=value;}
 void SetFullscreenMode(Type value){mode=value;} bool IsFullscreenModeDirty(){return mode!=actualMode;}
 bool IsScreenResolutionDirty(){return size!=actualSize;} void ConfirmVideoMode(){} void RevertVideoMode(){}
 void ApplyResolutionSettings(bool){actualMode=mode;actualSize=size;} void SaveSettings(){++saves;}
 bool IsVSyncEnabled(){return sync;} void SetVSyncEnabled(bool value){sync=value;}
 int GetOverallScalabilityLevel(){return quality;} void SetOverallScalabilityLevel(int n){quality=n;}
 void ApplyNonResolutionSettings(){}
};
`;
const verify=String.raw`
#define CHECK(cond) if(!(cond)){std::fprintf(stderr,"failed at line %d: %s\n",__LINE__,#cond);return 1;}
int main(){
 using namespace EKeys;
 UWorld world; FUltraGameSettings s;
 auto& data=*UGameUserSettings::GetGameUserSettings();
 auto key=[&](int k){s.HandleKey(k);};
 auto preview=[&](){key(Right);key(Up);key(Up);key(Enter);};
 s.Initialize(&world);
 CHECK(s.Open(true)&&s.FromPause());
 preview();
 CHECK(s.IsConfirmingDisplay()&&actualMode==WindowedFullscreen&&data.mode==Windowed&&data.saves==0);
 CHECK(config.saved["PendingDisplay"]);
 now=14.99;s.Tick();CHECK(s.IsConfirmingDisplay());
 now=15;s.Tick();CHECK(!s.IsConfirmingDisplay()&&actualMode==Windowed&&!config.saved["PendingDisplay"]);
 preview();key(Gamepad_FaceButton_Right);CHECK(actualMode==Windowed&&s.IsOpen());
 key(Escape);CHECK(!s.IsOpen());
 CHECK(s.Open(false)&&!s.FromPause());
 key(Gamepad_DPad_Left);key(Down);key(Left);key(Down);key(Right);key(Down);key(Right);
 key(Down);key(Left);key(Down);key(Right);key(Down);key(Right);key(Down);key(Gamepad_FaceButton_Bottom);
 CHECK(s.IsConfirmingDisplay()&&actualMode==Fullscreen&&actualSize.X==1600);
 CHECK(!data.sync&&data.quality==1&&data.saves==0);
 key(Left);key(Enter);
 CHECK(!s.IsOpen()&&data.mode==Fullscreen&&data.sync&&data.quality==2&&data.saves==1);
 CHECK(s.GetVolume()<1.f&&s.IsReducedMotion()&&s.GetTextScale()>1.f);
 CHECK(!config.saved["PendingDisplay"]);
 CHECK(s.Open(true));refused=true;preview();key(Left);key(Enter);
 CHECK(!s.IsConfirmingDisplay()&&actualMode==Fullscreen&&data.saves==1);
 refused=false;preview();s.Close();CHECK(actualMode==Fullscreen&&!s.IsOpen());
 CHECK(s.Open(false));preview();CHECK(config.saved["PendingDisplay"]);
 FUltraGameSettings restart;restart.Initialize(&world);
 CHECK(actualMode==Windowed&&!config.saved["PendingDisplay"]&&restart.IsReducedMotion()&&restart.GetTextScale()>1.f);
 // The desktop mode stored by UE differs from the actual launch viewport.
 // Applying without changes must not try a safe window. Reverting a preview
 // must return to the real window rather than the saved desktop mode.
 overrideArgs=true;
 for(auto width:{1024,1280,1680,1920}){
  actualSize=view.Size={width,720};actualMode=view.Mode=Windowed;
  data.mode=WindowedFullscreen;data.size={2560,1440};
  FUltraGameSettings launch;launch.Initialize(&world);CHECK(launch.Open(false));
  launch.HandleKey(Up);launch.HandleKey(Up);launch.HandleKey(Enter);
  CHECK(!launch.IsOpen()&&actualSize==view.Size);
  CHECK(launch.Open(true));launch.HandleKey(Right);launch.HandleKey(Up);launch.HandleKey(Up);launch.HandleKey(Enter);
  CHECK(launch.IsConfirmingDisplay()&&actualMode==WindowedFullscreen);
  launch.HandleKey(Escape);
  CHECK(actualMode==Windowed&&actualSize==view.Size);
 }
 view.Size={0,0};data.mode=WindowedFullscreen;data.size={2560,1440};
 FUltraGameSettings late;late.Initialize(&world);CHECK(late.Open(false));
 late.FirstFrame({1024,768});
 late.HandleKey(Right);late.HandleKey(Up);late.HandleKey(Up);late.HandleKey(Enter);
 CHECK(late.IsConfirmingDisplay()&&actualMode==WindowedFullscreen);
 late.FirstFrame({1920,1080});late.HandleKey(Escape);
 CHECK(actualMode==Windowed&&actualSize.X==1024&&actualSize.Y==768);
 view.Size=actualSize;overrideArgs=false;data.size={0,0};
 FUltraGameSettings firstRun;firstRun.Initialize(&world);CHECK(firstRun.Open(false));
 firstRun.HandleKey(Up);firstRun.HandleKey(Up);firstRun.HandleKey(Enter);
 CHECK(!firstRun.IsOpen()&&!firstRun.IsConfirmingDisplay());
 data.mode=Fullscreen;data.size={9999,8888};
 FUltraGameSettings unsupported;unsupported.Initialize(&world);CHECK(unsupported.Open(false));
 unsupported.HandleKey(Up);unsupported.HandleKey(Up);unsupported.HandleKey(Enter);
 CHECK(unsupported.IsConfirmingDisplay()&&actualMode==Windowed&&actualSize.X==1280);
 unsupported.Close();CHECK(data.mode==Windowed&&!config.saved["PendingDisplay"]);
 return 0;
}
`;
