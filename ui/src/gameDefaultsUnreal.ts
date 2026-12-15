// Generated as UltraGameSettings.h in the game's native source module.
export const unrealSettingsSource = String.raw`#pragma once

// UltraGameSettings.h | Native UE5 HUD settings menu. No UHT class, UMG or plugin.
// Include this BEFORE your HUD's .generated.h. Keep one FUltraGameSettings Settings;
// on the local AHUD. Requires the standard game module plus InputCore.
//
// BeginPlay: bind Settings.OnPreferencesChanged, then Settings.Initialize(GetWorld()).
// Wire both root menu actions: Settings.Open(false) from Main, Settings.Open(true)
// from Pause. The caller owns pause state, focus, and returning to that menu.
// DrawHUD: if (Settings.IsOpen()) { Settings.Poll(GetOwningPlayerController());
//     Settings.Draw(Canvas); return; }
// Keep HUD drawing enabled when paused. Poll once per frame in game input mode OR
// forward pressed keys to HandleKey from the controller with pause input enabled.
// Suppress gameplay and parent menu commands while open, including the closing key.
// Call Settings.Close() before travel or EndPlay. Tick() can also be called from
// a pause-enabled tick if the HUD may be hidden during a display preview.
// Read IsReducedMotion() to suppress camera shake and optional motion. Scale game
// text with GetTextScale(). The default master volume uses the world's audio
// device. Set bUseDeviceVolume=false before Initialize for a custom audio mixer.
// Validate display changes in a standalone or packaged game, outside embedded PIE.

#include "CoreMinimal.h"
#include "AudioDevice.h"
#include "AudioDeviceHandle.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "GameFramework/GameUserSettings.h"
#include "GameFramework/PlayerController.h"
#include "HAL/PlatformTime.h"
#include "InputCoreTypes.h"
#include "Kismet/KismetSystemLibrary.h"
#include "Misc/CommandLine.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/Parse.h"
#include "UnrealClient.h"
#include "UnrealEngine.h"

class FUltraGameSettings final
{
    enum class ERow : uint8 { Mode, Size, Sync, Quality, Audio, Motion, Scale, Apply, Back, Count };

    struct FOptions
    {
        FIntPoint Size = FIntPoint(1280, 720);
        EWindowMode::Type Mode = EWindowMode::Windowed;
        int32 Quality = -1;
        int32 Volume = 100;
        int32 TextPercent = 100;
        bool bVSync = false;
        bool bReduced = false;
    };

    FAudioDeviceHandle Audio;
    bool bInitialized = false, bDisplayAvailable = false;
    FOptions Saved, Draft;
    FIntPoint LaunchSize = FIntPoint::ZeroValue;
    EWindowMode::Type LaunchMode = EWindowMode::Windowed;
    bool bAwaitingViewport = false;
    TArray<FIntPoint> FullscreenSizes, WindowSizes;
    FIntPoint Desktop = FIntPoint::ZeroValue;
    ERow Focus = ERow::Mode;
    bool bOpen = false, bPause = false, bConfirm = false, bKeep = false;
    bool bRecovered = false;
    double Deadline = 0.0;
    FString Notice;

    static const TCHAR* Section() { return TEXT("UltraGame.Settings"); }
    static UGameUserSettings* User() { return UGameUserSettings::GetGameUserSettings(); }
    static bool ValidSize(FIntPoint P) { return P.X > 0 && P.Y > 0; }
    bool CanChangeDisplay() const
    {
        return bDisplayAvailable && !FPlatformProperties::HasFixedResolution();
    }

    FIntPoint SafeSize() const
    {
        if (!ValidSize(Desktop)) return FIntPoint(800, 600);
        return FIntPoint(FMath::Min(1280, FMath::Max(1, Desktop.X - 80)),
                         FMath::Min(720, FMath::Max(1, Desktop.Y - 100)));
    }

    void Enumerate(UGameUserSettings& S)
    {
        Desktop = S.GetDesktopResolution();
        FullscreenSizes.Reset();
        WindowSizes.Reset();
        TArray<FIntPoint> Sizes;
        if (UKismetSystemLibrary::GetSupportedFullscreenResolutions(Sizes))
        {
            for (FIntPoint P : Sizes) if (ValidSize(P)) FullscreenSizes.AddUnique(P);
        }
        Sizes.Reset();
        UKismetSystemLibrary::GetConvenientWindowedResolutions(Sizes);
        Sizes.Add(FIntPoint(800, 600));
        Sizes.Add(FIntPoint(1280, 720));
        Sizes.Add(FIntPoint(1600, 900));
        Sizes.Add(FIntPoint(1920, 1080));
        if (Saved.Mode == EWindowMode::Windowed) Sizes.Add(Saved.Size);
        WindowSizes.Add(SafeSize());
        for (FIntPoint P : Sizes)
        {
            if (ValidSize(P) && ValidSize(Desktop) && P.X <= Desktop.X && P.Y <= Desktop.Y)
                WindowSizes.AddUnique(P);
        }
        const auto Less = [](FIntPoint A, FIntPoint B) { return A.X == B.X ? A.Y < B.Y : A.X < B.X; };
        WindowSizes.Sort(Less);
        FullscreenSizes.Sort(Less);
    }

    bool Supported(const FOptions& O) const
    {
        if (!ValidSize(O.Size)) return false;
        if (O.Size == LaunchSize && O.Mode == LaunchMode) return true;
        if (O.Mode == EWindowMode::WindowedFullscreen) return O.Size == Desktop;
        return (O.Mode == EWindowMode::Fullscreen ? FullscreenSizes : WindowSizes).Contains(O.Size);
    }

    void SetPending(bool bValue)
    {
        if (!GConfig) return;
        GConfig->SetBool(Section(), TEXT("PendingDisplay"), bValue, GGameUserSettingsIni);
        GConfig->Flush(false, GGameUserSettingsIni);
    }

    void ApplyPreferences()
    {
        if (bUseDeviceVolume && Audio.IsValid()) Audio->SetTransientPrimaryVolume(GetVolume());
        if (OnPreferencesChanged) OnPreferencesChanged(GetVolume(), IsReducedMotion(), GetTextScale());
    }

    void SafeWindow(UGameUserSettings& S)
    {
        bAwaitingViewport = false;
        LaunchSize = FIntPoint::ZeroValue;
        Desktop = S.GetDesktopResolution();
        S.SetFullscreenMode(EWindowMode::Windowed);
        S.SetScreenResolution(SafeSize());
        S.ApplyResolutionSettings(false);
        S.ConfirmVideoMode();
        S.SaveSettings();
        SetPending(false);
    }

    void Revert(const TCHAR* Reason)
    {
        if (!bConfirm) return;
        bConfirm = false;
        UGameUserSettings* S = User();
        if (S)
        {
            S->RevertVideoMode();
            Enumerate(*S);
            if (Supported(Saved))
            {
                S->SetFullscreenMode(Saved.Mode);
                S->SetScreenResolution(Saved.Size);
                S->ApplyResolutionSettings(false);
                SetPending(false);
            }
            else
            {
                SafeWindow(*S);
                Saved.Mode = S->GetFullscreenMode();
                Saved.Size = S->GetScreenResolution();
                Reason = TEXT("Unsupported resolution. Restored a safe window.");
            }
        }
        Draft.Size = Saved.Size;
        Draft.Mode = Saved.Mode;
        Notice = Reason;
        Focus = ERow::Mode;
    }

    void Commit(UGameUserSettings& S)
    {
        if (bConfirm)
        {
            if (FPlatformTime::Seconds() >= Deadline)
            {
                Revert(TEXT("Timed out. Previous display restored."));
                return;
            }
            S.SetScreenResolution(Draft.Size);
            S.SetFullscreenMode(Draft.Mode);
            // The driver or operating system may have refused the request.
            if (S.IsScreenResolutionDirty() || S.IsFullscreenModeDirty())
            {
                Revert(TEXT("Unsupported resolution or mode. Display restored."));
                return;
            }
            S.ConfirmVideoMode();
            S.ApplyResolutionSettings(false);
            bAwaitingViewport = false;
            LaunchSize = FIntPoint::ZeroValue;
        }
        S.SetVSyncEnabled(Draft.bVSync);
        if (Draft.Quality >= 0 && Draft.Quality != Saved.Quality)
            S.SetOverallScalabilityLevel(Draft.Quality);
        S.ApplyNonResolutionSettings();
        S.SaveSettings();
        Saved = Draft;
        if (GConfig)
        {
            GConfig->SetInt(Section(), TEXT("MasterVolume"), Saved.Volume, GGameUserSettingsIni);
            GConfig->SetInt(Section(), TEXT("TextPercent"), Saved.TextPercent, GGameUserSettingsIni);
            GConfig->SetBool(Section(), TEXT("ReducedMotion"), Saved.bReduced, GGameUserSettingsIni);
            SetPending(false);
        }
        bConfirm = false;
        bOpen = false;
        ApplyPreferences();
    }

    void Apply()
    {
        UGameUserSettings* S = User();
        if (!S) { Notice = TEXT("Game settings unavailable."); return; }
        if (Draft.Mode == Saved.Mode && Draft.Size == Saved.Size) { Commit(*S); return; }
        Enumerate(*S);
        if (!CanChangeDisplay() || !Supported(Draft) || !GConfig)
        {
            Notice = TEXT("Unsupported resolution. Select a different display mode.");
            Focus = ERow::Mode;
            return;
        }
        // Preview without changing serialized resolution fields. A startup
        // marker also covers interruption by a crash or an external save.
        SetPending(true);
        bConfirm = true;
        bKeep = false;
        Deadline = FPlatformTime::Seconds() + 15.0;
        UGameUserSettings::RequestResolutionChange(Draft.Size.X, Draft.Size.Y, Draft.Mode, false);
    }

    // BeginPlay can run before a viewport receives its first nonzero extent.
    // Use the first actual HUD frame in that case, including offscreen runs.
    void ObserveViewport(FIntPoint Pixels)
    {
        if (!bAwaitingViewport || !ValidSize(Pixels) || bConfirm) return;
        bAwaitingViewport = false;
        LaunchSize = Pixels;
        Saved.Size = Draft.Size = LaunchSize;
        Saved.Mode = Draft.Mode = LaunchMode;
        if (LaunchMode == EWindowMode::Windowed) WindowSizes.AddUnique(Pixels);
        if (LaunchMode == EWindowMode::Fullscreen) FullscreenSizes.AddUnique(Pixels);
        if (LaunchMode == EWindowMode::WindowedFullscreen) Desktop = Pixels;
    }

    void Adjust(int32 Step)
    {
        Notice.Reset();
        if ((Focus == ERow::Mode || Focus == ERow::Size) && !CanChangeDisplay())
        {
            Notice = TEXT("Display changes require a standalone game and a resizable display.");
            return;
        }
        switch (Focus)
        {
            case ERow::Mode:
            {
                const EWindowMode::Type Modes[] = {EWindowMode::Windowed, EWindowMode::WindowedFullscreen, EWindowMode::Fullscreen};
                const int32 I = Draft.Mode == Modes[0] ? 0 : Draft.Mode == Modes[1] ? 1 : 2;
                Draft.Mode = Modes[(I + Step + 3) % 3];
                if (Draft.Mode == EWindowMode::WindowedFullscreen) Draft.Size = Desktop;
                else if (!Supported(Draft))
                {
                    const auto& Choices = Draft.Mode == EWindowMode::Fullscreen ? FullscreenSizes : WindowSizes;
                    Draft.Size = Choices.IsEmpty() ? FIntPoint::ZeroValue :
                        Draft.Mode == EWindowMode::Windowed ? SafeSize() : Choices.Last();
                }
                if (!Supported(Draft)) Notice = TEXT("Unsupported resolution. Choose another display mode.");
                break;
            }
            case ERow::Size:
            {
                if (Draft.Mode == EWindowMode::WindowedFullscreen)
                {
                    Notice = TEXT("Borderless uses the desktop resolution.");
                    return;
                }
                const auto& Choices = Draft.Mode == EWindowMode::Fullscreen ? FullscreenSizes : WindowSizes;
                if (Choices.IsEmpty()) { Notice = TEXT("No supported resolutions reported."); return; }
                const int32 I = Choices.IndexOfByKey(Draft.Size);
                Draft.Size = Choices[I == INDEX_NONE ? 0 : (I + Step + Choices.Num()) % Choices.Num()];
                break;
            }
            case ERow::Sync: Draft.bVSync = !Draft.bVSync; break;
            case ERow::Quality: Draft.Quality = Draft.Quality < 0 ? 2 : (Draft.Quality + Step + 5) % 5; break;
            case ERow::Audio: Draft.Volume = FMath::Clamp(Draft.Volume + Step * 5, 0, 100); break;
            case ERow::Motion: Draft.bReduced = !Draft.bReduced; break;
            case ERow::Scale: Draft.TextPercent = FMath::Clamp(Draft.TextPercent + Step * 10, 80, 160); break;
            default: break;
        }
    }

public:
    bool bUseDeviceVolume = true;
    TFunction<void(float, bool, float)> OnPreferencesChanged;

    bool IsOpen() const { return bOpen; }
    bool FromPause() const { return bPause; }
    bool IsConfirmingDisplay() const { return bConfirm; }
    bool IsReducedMotion() const { return Saved.bReduced; }
    float GetVolume() const { return Saved.Volume * 0.01f; }
    float GetTextScale() const { return Saved.TextPercent * 0.01f; }

    void Initialize(UWorld* InWorld)
    {
        Close();
        bInitialized = InWorld != nullptr;
        bDisplayAvailable = InWorld && !InWorld->IsPlayInEditor();
        Audio.Reset();
        if (InWorld && bUseDeviceVolume) Audio = InWorld->GetAudioDevice();
        bool bPending = false;
        if (GConfig)
        {
            GConfig->GetInt(Section(), TEXT("MasterVolume"), Saved.Volume, GGameUserSettingsIni);
            GConfig->GetInt(Section(), TEXT("TextPercent"), Saved.TextPercent, GGameUserSettingsIni);
            GConfig->GetBool(Section(), TEXT("ReducedMotion"), Saved.bReduced, GGameUserSettingsIni);
            GConfig->GetBool(Section(), TEXT("PendingDisplay"), bPending, GGameUserSettingsIni);
        }
        Saved.Volume = FMath::Clamp(Saved.Volume, 0, 100);
        Saved.TextPercent = FMath::Clamp(Saved.TextPercent, 80, 160);
        LaunchSize = FIntPoint::ZeroValue;
        bAwaitingViewport = false;
        if (bPending && CanChangeDisplay() && User())
        {
            SafeWindow(*User());
            bRecovered = true;
        }
        else if (CanChangeDisplay() && User())
        {
            // UE can launch with a different window from the saved user
            // settings. Use the real viewport, never the requested dimensions.
            // An unsupported saved mode without an override still needs recovery.
            const TCHAR* Args = FCommandLine::Get();
            int32 Requested = 0;
            const bool bOverride = FParse::Param(Args, TEXT("windowed"))
                || FParse::Param(Args, TEXT("fullscreen"))
                || FParse::Param(Args, TEXT("borderless"))
                || FParse::Value(Args, TEXT("ResX="), Requested)
                || FParse::Value(Args, TEXT("ResY="), Requested);
            UGameViewportClient* Client = InWorld->GetGameViewport();
            FViewport* View = Client ? Client->Viewport : nullptr;
            const bool bOffscreen = FParse::Param(Args, TEXT("RenderOffScreen"));
            if (bOverride || bOffscreen || !ValidSize(User()->GetScreenResolution()))
            {
                LaunchMode = View ? View->GetWindowMode() : GSystemResolution.WindowMode;
                if (View) LaunchSize = View->GetSizeXY();
                bAwaitingViewport = bOffscreen || !ValidSize(LaunchSize);
            }
        }
        ApplyPreferences();
    }

    bool Open(bool bFromPause)
    {
        UGameUserSettings* S = User();
        if (!S || !bInitialized || bOpen) return false;
        bPause = bFromPause;
        bOpen = true;
        Focus = ERow::Mode;
        Saved.Mode = ValidSize(LaunchSize) ? LaunchMode : S->GetFullscreenMode();
        Saved.Size = ValidSize(LaunchSize) ? LaunchSize : S->GetScreenResolution();
        Saved.bVSync = S->IsVSyncEnabled();
        Saved.Quality = S->GetOverallScalabilityLevel();
        Enumerate(*S);
        Draft = Saved;
        Notice = bRecovered ? TEXT("Interrupted display test. Safe window restored.") : TEXT("");
        bRecovered = false;
        if (CanChangeDisplay() && !bAwaitingViewport && !Supported(Draft))
        {
            Draft.Size = SafeSize();
            Draft.Mode = EWindowMode::Windowed;
            Notice = TEXT("Unsupported resolution. Apply to test a safe window.");
        }
        return true;
    }

    void Close()
    {
        Revert(TEXT("Display restored."));
        bOpen = false;
    }

    void Tick()
    {
        if (bConfirm && FPlatformTime::Seconds() >= Deadline)
            Revert(TEXT("Timed out. Previous display restored."));
    }

    bool HandleKey(const FKey& Key)
    {
        if (!bOpen) return false;
        const bool bWasConfirming = bConfirm;
        Tick();
        if (bWasConfirming && !bConfirm) return true;
        const bool Up = Key == EKeys::Up || Key == EKeys::Gamepad_DPad_Up;
        const bool Down = Key == EKeys::Down || Key == EKeys::Gamepad_DPad_Down;
        const bool Left = Key == EKeys::Left || Key == EKeys::Gamepad_DPad_Left;
        const bool Right = Key == EKeys::Right || Key == EKeys::Gamepad_DPad_Right;
        const bool Accept = Key == EKeys::Enter || Key == EKeys::Gamepad_FaceButton_Bottom;
        const bool Cancel = Key == EKeys::Escape || Key == EKeys::Gamepad_FaceButton_Right;
        if (bConfirm)
        {
            if (Cancel || (Accept && !bKeep)) Revert(TEXT("Previous display restored."));
            else if (Accept && User()) Commit(*User());
            else if (Left || Right || Up || Down) bKeep = !bKeep;
            return true;
        }
        if (Cancel || (Accept && Focus == ERow::Back)) Close();
        else if (Up || Down)
        {
            const int32 Count = int32(ERow::Count);
            Focus = ERow((int32(Focus) + Count + (Up ? -1 : 1)) % Count);
        }
        else if (Accept && Focus == ERow::Apply) Apply();
        else if (Left || Right || Accept) Adjust(Left ? -1 : 1);
        return true;
    }

    void Poll(APlayerController* PC)
    {
        if (!PC || !bOpen) return;
        const FKey Keys[] = {EKeys::Escape, EKeys::Gamepad_FaceButton_Right,
            EKeys::Up, EKeys::Down, EKeys::Left, EKeys::Right, EKeys::Enter,
            EKeys::Gamepad_DPad_Up, EKeys::Gamepad_DPad_Down,
            EKeys::Gamepad_DPad_Left, EKeys::Gamepad_DPad_Right, EKeys::Gamepad_FaceButton_Bottom};
        for (const FKey& Key : Keys)
        {
            if (PC->WasInputKeyJustPressed(Key)) { HandleKey(Key); break; }
        }
    }

    void Draw(UCanvas* C)
    {
        Tick();
        if (!bOpen || !C || C->ClipX <= 0 || C->ClipY <= 0) return;
        ObserveViewport(FIntPoint(C->SizeX, C->SizeY));
        const float Unit = FMath::Min(C->ClipX / 840.f, C->ClipY / 710.f);
        const float X = 0.5f * (C->ClipX - 760.f * Unit);
        const float Y = 0.5f * (C->ClipY - 642.f * Unit);
        const FLinearColor Ink(0.94f, 0.94f, 1.f), Muted(0.61f, 0.64f, 0.8f);
        const FLinearColor Accent(0.71f, 0.56f, 1.f), Warning(1.f, 0.73f, 0.37f);
        const FLinearColor Tile(0.036f, 0.038f, 0.075f), Selected(0.17f, 0.11f, 0.36f);
        const auto Box = [=](float A, float B, float W, float H, FLinearColor Color)
        {
            C->K2_DrawTexture(nullptr, FVector2D(X + A * Unit, Y + B * Unit),
                FVector2D(W * Unit, H * Unit), FVector2D::ZeroVector, FVector2D::UnitVector, Color);
        };
        UFont* Font = UEngine::GetMediumFont();
        const float FontScale = Draft.TextPercent * 0.01f;
        const auto Text = [=](const FString& Value, float A, float B, float MaxWidth,
                              float Height, FLinearColor Color, bool bAlignRight = false)
        {
            if (Value.IsEmpty()) return;
            const FVector2D Bounds = C->K2_TextSize(Font, Value, FVector2D::UnitVector);
            if (Bounds.X <= 0 || Bounds.Y <= 0) return;
            const float Size = Unit * FMath::Min(MaxWidth / float(Bounds.X),
                FMath::Min(Height * FontScale, 36.f) / float(Bounds.Y));
            const float Left = X + A * Unit - (bAlignRight ? float(Bounds.X) * Size : 0.f);
            const float Top = Y + B * Unit - 0.5f * float(Bounds.Y) * Size;
            C->K2_DrawText(Font, Value, FVector2D(Left, Top), FVector2D(Size, Size), Color);
        };
        C->K2_DrawTexture(nullptr, FVector2D::ZeroVector, FVector2D(C->ClipX, C->ClipY),
            FVector2D::ZeroVector, FVector2D::UnitVector, FLinearColor(0.004f, 0.006f, 0.018f, 0.79f));
        Box(0, 0, 760, 642, FLinearColor(0.018f, 0.018f, 0.043f));
        Box(0, 0, 760, 4, Accent);
        Text(TEXT("Settings"), 32, 44, 420, 34, Ink);
        Text(bPause ? TEXT("PAUSED") : TEXT("MAIN MENU"), 728, 44, 252, 17, Accent, true);

        const TCHAR* Mode = Draft.Mode == EWindowMode::Windowed ? TEXT("Windowed") :
            Draft.Mode == EWindowMode::WindowedFullscreen ? TEXT("Borderless") : TEXT("Fullscreen");
        const FString Resolution = ValidSize(Draft.Size)
            ? FString::Printf(TEXT("%d x %d"), Draft.Size.X, Draft.Size.Y) : TEXT("Unavailable");
        if (bConfirm)
        {
            const float Remaining = FMath::Clamp(float(Deadline - FPlatformTime::Seconds()), 0.f, 15.f);
            Text(TEXT("Keep this display?"), 32, 170, 696, 34, Ink);
            Text(FString(Mode) + TEXT("   /   ") + Resolution, 32, 222, 696, 23, Muted);
            Text(FString::Printf(TEXT("Reverting in %d seconds"), FMath::CeilToInt(Remaining)), 32, 300, 696, 23, Warning);
            Box(32, 334, 696, 7, Tile);
            Box(32, 334, 696 * Remaining / 15.f, 7, Warning);
            Box(32, 390, 338, 68, bKeep ? Selected : Tile);
            Box(390, 390, 338, 68, bKeep ? Tile : Selected);
            Text(bKeep ? TEXT("> Keep") : TEXT("Keep"), 54, 424, 294, 24, Ink);
            Text(bKeep ? TEXT("Revert") : TEXT("> Revert"), 412, 424, 294, 24, Ink);
            Text(TEXT("Left / right to choose    Enter or A to confirm    Esc or B to revert"),
                32, 600, 696, 18, Muted);
            return;
        }

        const TCHAR* Levels[] = {TEXT("Low"), TEXT("Medium"), TEXT("High"), TEXT("Epic"), TEXT("Cinematic")};
        const TCHAR* Labels[] = {TEXT("Display mode"), TEXT("Resolution"), TEXT("VSync"),
            TEXT("Graphics quality"), TEXT("Master volume"), TEXT("Reduced motion"),
            TEXT("Text scale"), TEXT("Apply settings"), TEXT("Back without saving")};
        const FString Values[] = {Mode, Resolution, Draft.bVSync ? TEXT("On") : TEXT("Off"),
            Draft.Quality >= 0 && Draft.Quality < 5 ? Levels[Draft.Quality] : TEXT("Custom"),
            FString::Printf(TEXT("%d%%"), Draft.Volume), Draft.bReduced ? TEXT("On") : TEXT("Off"),
            FString::Printf(TEXT("%d%%"), Draft.TextPercent), TEXT(""), TEXT("")};
        for (int32 I = 0; I < int32(ERow::Count); ++I)
        {
            const float Top = 82.f + 50.f * I;
            const bool Active = I == int32(Focus);
            Box(28, Top, 704, 45, Active ? Selected : Tile);
            if (Active) Box(28, Top, 5, 45, Accent);
            Text(Labels[I], 49, Top + 22, 360, 21, Active ? Ink : Muted);
            if (!Values[I].IsEmpty())
            {
                const FString Value = Active ? FString(TEXT("<  ")) + Values[I] + TEXT("  >") : Values[I];
                Text(Value, 711, Top + 22, 290, 21, Active ? Accent : Ink, true);
            }
            else if (Active) Text(TEXT("Enter / A"), 711, Top + 22, 240, 19, Accent, true);
        }
        if (!Notice.IsEmpty()) Text(Notice, 32, 556, 696, 19, Warning);
        else Text(TEXT("Display changes have a 15-second confirmation timer."), 32, 556, 696, 18, Muted);
        Text(TEXT("Arrows / D-pad to adjust    Enter or A to select    Esc or B to go back"),
            32, 606, 696, 18, Muted);
    }
};
`;
