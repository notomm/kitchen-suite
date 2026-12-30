// SPDX-License-Identifier: MIT
// Written by Ladle (Kitchen Suite): the parent class of every UI made with Ladle. Exporting again replaces this file.
#pragma once

#include "CoreMinimal.h"
#include "Blueprint/UserWidget.h"
#include "LadleWidget.generated.h"

class UButton;
class UWidgetAnimation;
class ULadleWidget;

/** One value of a layer in a state: Prop is position, scale, rotation, opacity, tint or fx:<shader value>. */
USTRUCT()
struct FLadleValue
{
	GENERATED_BODY()
	UPROPERTY() FString Widget;
	UPROPERTY() FString Prop;
	UPROPERTY() TArray<double> V;
};

USTRUCT()
struct FLadleState
{
	GENERATED_BODY()
	UPROPERTY() FString State;
	UPROPERTY() TArray<FLadleValue> Values;
};

USTRUCT()
struct FLadleAct
{
	GENERATED_BODY()
	UPROPERTY() FString On;
	UPROPERTY() FString Do;
	UPROPERTY() FString To;
	UPROPERTY() bool bWait = false;
};

USTRUCT()
struct FLadleButton
{
	GENERATED_BODY()
	UPROPERTY() FString Name;
	UPROPERTY() FString Click;
	UPROPERTY() bool bToggle = false;
	UPROPERTY() bool bOff = false;
	UPROPERTY() double Time = 0.12;
	UPROPERTY() TArray<FLadleState> States;
	UPROPERTY() TArray<FLadleAct> Acts;
};

USTRUCT()
struct FLadleBind
{
	GENERATED_BODY()
	UPROPERTY() FString Name;
	UPROPERTY() FString Widget;
	UPROPERTY() bool bBar = false;
};

/** A shader value in an animation. Keys: time, value, 1 = hold it until the next key; and again. */
USTRUCT()
struct FLadleCurve
{
	GENERATED_BODY()
	UPROPERTY() FString Anim;
	UPROPERTY() FString Widget;
	UPROPERTY() FString Param;
	UPROPERTY() int32 C = 0;
	UPROPERTY() TArray<double> Keys;
};

/** A shader value of a layer, at rest. */
USTRUCT()
struct FLadleShader
{
	GENERATED_BODY()
	UPROPERTY() FString Widget;
	UPROPERTY() FString Param;
	UPROPERTY() TArray<double> V;
};

USTRUCT()
struct FLadleData
{
	GENERATED_BODY()
	UPROPERTY() FString Open;
	UPROPERTY() FString Idle;
	UPROPERTY() TArray<FString> PingPong;
	UPROPERTY() TArray<FString> Loops;
	UPROPERTY() FString Recipe;
	UPROPERTY() TArray<FLadleButton> Buttons;
	UPROPERTY() TArray<FLadleBind> Binds;
	UPROPERTY() TArray<FLadleCurve> Curves;
	UPROPERTY() TArray<FLadleShader> Shaders;
};

/** Tells the UI which button an event came from. */
UCLASS()
class ULadleButtonLink : public UObject
{
	GENERATED_BODY()
public:
	UPROPERTY() TObjectPtr<ULadleWidget> Owner;
	int32 Index = 0;
	UFUNCTION() void Clicked();
	UFUNCTION() void Hovered();
	UFUNCTION() void Unhovered();
	UFUNCTION() void Pressed();
	UFUNCTION() void Released();
};

DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FLadleNameEvent, FName, Name);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FLadleToggleEvent, FName, Button, bool, bOn);

UCLASS(Blueprintable)
class LADLEUI_API ULadleWidget : public UUserWidget
{
	GENERATED_BODY()

public:
	/** A button was pressed. The name is the layer's name in Ladle. */
	UPROPERTY(BlueprintAssignable, Category = "Ladle") FLadleNameEvent OnButtonPressed;
	/** A toggle was switched on or off. */
	UPROPERTY(BlueprintAssignable, Category = "Ladle") FLadleToggleEvent OnButtonToggled;
	/** An action “Send a signal”. */
	UPROPERTY(BlueprintAssignable, Category = "Ladle") FLadleNameEvent OnSignal;

	/** Buttons, actions and values, written by Ladle. */
	UPROPERTY(EditDefaultsOnly, BlueprintReadOnly, Category = "Ladle", meta = (MultiLine = "true")) FString LadleData;
	/** The UIs that the actions “Open another artboard” open. */
	UPROPERTY(EditDefaultsOnly, BlueprintReadOnly, Category = "Ladle") TMap<FString, TSoftClassPtr<UUserWidget>> Screens;

	/** Changes a text that has a value name in Ladle. */
	UFUNCTION(BlueprintCallable, Category = "Ladle") void SetTextValue(FName Name, FText Text);
	/** Fills a bar that has a value name in Ladle, from 0 to 1. */
	UFUNCTION(BlueprintCallable, Category = "Ladle") void SetBarValue(FName Name, double Value);
	UFUNCTION(BlueprintCallable, Category = "Ladle") void SetButtonDisabled(FName Button, bool bDisabled);
	/** Switches a toggle without running its actions. */
	UFUNCTION(BlueprintCallable, Category = "Ladle") void SetButtonOn(FName Button, bool bOn);
	UFUNCTION(BlueprintPure, Category = "Ladle") bool IsButtonOn(FName Button) const;
	/** Changes a value of a layer's shader. Layer and value have their names in Ladle; a number uses only the first part of the colour. */
	UFUNCTION(BlueprintCallable, Category = "Ladle") void SetShaderValue(FName Layer, FName Value, FLinearColor Colour);
	/** Plays an animation by its name in Ladle. */
	UFUNCTION(BlueprintCallable, Category = "Ladle") void PlayByName(FString Animation);

	void HandleClick(int32 Index);
	void HandleHover(int32 Index, bool bOver);
	void HandleDown(int32 Index, bool bDown);

protected:
	virtual void NativeOnInitialized() override;
	virtual void NativeConstruct() override;
	virtual void NativeTick(const FGeometry& Geometry, float DeltaTime) override;
	virtual void OnAnimationFinished_Implementation(const UWidgetAnimation* Animation) override;

private:
	struct FLive
	{
		TWeakObjectPtr<UButton> Button;
		bool bOver = false;
		bool bDown = false;
		bool bOn = false;
		bool bFocus = false;
	};
	struct FTween
	{
		TArray<double> From;
		TArray<double> To;
		double T = 0.0;
		double Time = 0.1;
	};

	FLadleData Data;
	TArray<FLive> Live;
	TMap<FString, FTween> Tweens;
	TMap<FString, TArray<double>> Rest;
	TMap<FString, TArray<double>> Tints;
	TMap<FString, TArray<double>> Fx;
	TWeakObjectPtr<const UWidgetAnimation> Current;
	FString CurrentName;
	bool bCurrentRan = false;
	UPROPERTY() TArray<TObjectPtr<ULadleButtonLink>> Links;
	TWeakObjectPtr<const UWidgetAnimation> Waiting;
	TFunction<void()> Then;

	int32 FindButton(FName Button) const;
	void Refresh(int32 Index, bool bNow = false);
	TArray<double> Get(const FString& Key) const;
	void Set(const FString& Key, const TArray<double>& V);
	void Tint(UWidget* Widget, const FLinearColor& Colour);
	void Shade(const FString& Animation, double Time);
	void Fire(int32 Index, const TCHAR* Event);
	void Run(TArray<FLadleAct> List, int32 At);
	UWidgetAnimation* FindAnimation(const FString& Name) const;
	bool Play(const FString& Name, TFunction<void()> After = nullptr);
	void Recipe(const FString& Function);
	bool OpenScreen(const FString& Name);
};
