// SPDX-License-Identifier: MIT
// Written by Ladle (Kitchen Suite). It does the same steps as Ladle's “Try it” and as ladle_ui.gd in Godot.
#include "LadleWidget.h"
#include "LadlePuppet.h"
#include "LadleView.h"

#include "Animation/WidgetAnimation.h"
#include "Blueprint/WidgetBlueprintGeneratedClass.h"
#include "Blueprint/WidgetTree.h"
#include "Components/ActorComponent.h"
#include "Components/Button.h"
#include "Components/Image.h"
#include "Components/PanelWidget.h"
#include "Components/RetainerBox.h"
#include "Components/TextBlock.h"
#include "JsonObjectConverter.h"
#include "Kismet/KismetSystemLibrary.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/UObjectIterator.h"

void ULadleButtonLink::Clicked() { if (Owner) Owner->HandleClick(Index); }
void ULadleButtonLink::Hovered() { if (Owner) Owner->HandleHover(Index, true); }
void ULadleButtonLink::Unhovered() { if (Owner) Owner->HandleHover(Index, false); }
void ULadleButtonLink::Pressed() { if (Owner) Owner->HandleDown(Index, true); }
void ULadleButtonLink::Released() { if (Owner) Owner->HandleDown(Index, false); }

void ULadleWidget::NativeOnInitialized()
{
	Super::NativeOnInitialized();
	if (LadleData.IsEmpty() || !FJsonObjectConverter::JsonObjectStringToUStruct(LadleData, &Data, 0, 0))
	{
		return;
	}
	for (const FLadleShader& S : Data.Shaders)
	{
		Fx.Add(S.Widget + TEXT("|fx:") + S.Param, S.V);
	}
	Live.SetNum(Data.Buttons.Num());
	for (int32 I = 0; I < Data.Buttons.Num(); ++I)
	{
		const FLadleButton& B = Data.Buttons[I];
		for (const FLadleState& S : B.States)
		{
			for (const FLadleValue& V : S.Values)
			{
				const FString Key = V.Widget + TEXT("|") + V.Prop;
				if (!Rest.Contains(Key))
				{
					Rest.Add(Key, Get(Key));
				}
			}
		}
		UButton* Button = Cast<UButton>(GetWidgetFromName(FName(*B.Click)));
		Live[I].Button = Button;
		ULadleButtonLink* Link = NewObject<ULadleButtonLink>(this);
		Link->Owner = this;
		Link->Index = I;
		Links.Add(Link);
		if (Button)
		{
			Button->OnClicked.AddDynamic(Link, &ULadleButtonLink::Clicked);
			Button->OnHovered.AddDynamic(Link, &ULadleButtonLink::Hovered);
			Button->OnUnhovered.AddDynamic(Link, &ULadleButtonLink::Unhovered);
			Button->OnPressed.AddDynamic(Link, &ULadleButtonLink::Pressed);
			Button->OnReleased.AddDynamic(Link, &ULadleButtonLink::Released);
			Button->SetIsEnabled(!B.bOff);
		}
		Refresh(I, true);
	}
}

void ULadleWidget::NativeConstruct()
{
	Super::NativeConstruct();
	if (!Data.Open.IsEmpty() && Play(Data.Open, [this]() { Play(Data.Idle); }))
	{
		return;
	}
	Play(Data.Idle);
}

void ULadleWidget::NativeTick(const FGeometry& Geometry, float DeltaTime)
{
	Super::NativeTick(Geometry, DeltaTime);
	for (int32 I = 0; I < Live.Num(); ++I)
	{
		const UButton* Button = Live[I].Button.Get();
		const bool bFocus = Button && Button->HasKeyboardFocus() && !Button->IsHovered();
		if (bFocus != Live[I].bFocus)
		{
			Live[I].bFocus = bFocus;
			Refresh(I);
		}
	}
	if (const UWidgetAnimation* A = Current.Get())
	{
		const bool bRuns = IsAnimationPlaying(A);
		if (bRuns || bCurrentRan)
		{
			Shade(CurrentName, bRuns ? GetAnimationCurrentTime(A) : A->GetEndTime());
		}
		bCurrentRan |= bRuns;
		if (!bRuns && bCurrentRan)
		{
			Current = nullptr;
		}
	}
	TArray<FString> Done;
	for (TPair<FString, FTween>& Pair : Tweens)
	{
		FTween& W = Pair.Value;
		W.T += DeltaTime;
		const double K = FMath::Min(1.0, W.T / W.Time);
		const double E = 1.0 - FMath::Pow(1.0 - K, 3.0);
		TArray<double> V;
		for (int32 C = 0; C < W.To.Num(); ++C)
		{
			V.Add(W.From[C] + (W.To[C] - W.From[C]) * E);
		}
		Set(Pair.Key, V);
		if (K >= 1.0)
		{
			Done.Add(Pair.Key);
		}
	}
	for (const FString& Key : Done)
	{
		Tweens.Remove(Key);
	}
}

// ---------------------------------------------------------------- states

int32 ULadleWidget::FindButton(FName Button) const
{
	return Data.Buttons.IndexOfByPredicate([Button](const FLadleButton& B) { return FName(*B.Name) == Button; });
}

void ULadleWidget::HandleHover(int32 Index, bool bOver)
{
	Live[Index].bOver = bOver;
	Refresh(Index);
	Fire(Index, bOver ? TEXT("hover") : TEXT("leave"));
}

void ULadleWidget::HandleDown(int32 Index, bool bDown)
{
	Live[Index].bDown = bDown;
	Refresh(Index);
}

void ULadleWidget::HandleClick(int32 Index)
{
	// A button that faded out cannot be pressed.
	double Alpha = 1.0;
	for (const UWidget* W = Live[Index].Button.Get(); W; W = W->GetParent())
	{
		Alpha *= W->GetRenderOpacity();
	}
	if (Alpha < 0.05)
	{
		return;
	}
	const FLadleButton& B = Data.Buttons[Index];
	const FName Name(*B.Name);
	OnButtonPressed.Broadcast(Name);
	if (B.bToggle)
	{
		Live[Index].bOn = !Live[Index].bOn;
		Refresh(Index);
		OnButtonToggled.Broadcast(Name, Live[Index].bOn);
		Fire(Index, Live[Index].bOn ? TEXT("on") : TEXT("off"));
	}
	Fire(Index, TEXT("press"));
}

void ULadleWidget::Refresh(int32 Index, bool bNow)
{
	const FLadleButton& B = Data.Buttons[Index];
	const FLive& L = Live[Index];
	TArray<FString> Use;
	if (L.bOn)
	{
		Use.Add(TEXT("on"));
	}
	if (L.Button.IsValid() && !L.Button->GetIsEnabled())
	{
		Use.Add(TEXT("disabled"));
	}
	else if (L.bDown)
	{
		Use.Add(TEXT("pressed"));
	}
	else if (L.bOver || L.bFocus)
	{
		Use.Add(TEXT("hover"));
	}
	TMap<FString, TArray<double>> Goal;
	for (const FLadleState& S : B.States)
	{
		for (const FLadleValue& V : S.Values)
		{
			const FString Key = V.Widget + TEXT("|") + V.Prop;
			Goal.Add(Key, Rest[Key]);
		}
	}
	for (const FString& Name : Use)
	{
		for (const FLadleState& S : B.States)
		{
			if (S.State == Name)
			{
				for (const FLadleValue& V : S.Values)
				{
					Goal.Add(V.Widget + TEXT("|") + V.Prop, V.V);
				}
			}
		}
	}
	for (const TPair<FString, TArray<double>>& Pair : Goal)
	{
		Tweens.Remove(Pair.Key);
		const TArray<double> From = Get(Pair.Key);
		if (From.Num() != Pair.Value.Num() || From == Pair.Value)
		{
			continue;
		}
		if (bNow || B.Time <= 0.0)
		{
			Set(Pair.Key, Pair.Value);
			continue;
		}
		FTween W;
		W.From = From;
		W.To = Pair.Value;
		W.Time = B.Time;
		Tweens.Add(Pair.Key, W);
	}
}

TArray<double> ULadleWidget::Get(const FString& Key) const
{
	FString Name, Prop;
	Key.Split(TEXT("|"), &Name, &Prop);
	const UWidget* W = GetWidgetFromName(FName(*Name));
	if (!W)
	{
		return {};
	}
	if (Prop.StartsWith(TEXT("fx:")))
	{
		const TArray<double>* Value = Fx.Find(Key);
		return Value ? *Value : TArray<double>();
	}
	const FWidgetTransform T = W->GetRenderTransform();
	if (Prop == TEXT("position")) return { double(T.Translation.X), double(T.Translation.Y) };
	if (Prop == TEXT("scale")) return { double(T.Scale.X), double(T.Scale.Y) };
	if (Prop == TEXT("rotation")) return { double(T.Angle) };
	if (Prop == TEXT("opacity")) return { double(W->GetRenderOpacity()) };
	const TArray<double>* Known = Tints.Find(Key);
	return Known ? *Known : TArray<double>{ 1.0, 1.0, 1.0 };
}

void ULadleWidget::Set(const FString& Key, const TArray<double>& V)
{
	FString Name, Prop;
	Key.Split(TEXT("|"), &Name, &Prop);
	UWidget* W = GetWidgetFromName(FName(*Name));
	if (!W || V.IsEmpty())
	{
		return;
	}
	if (Prop == TEXT("opacity"))
	{
		W->SetRenderOpacity(float(V[0]));
		return;
	}
	if (Prop.StartsWith(TEXT("fx:")))
	{
		Fx.Add(Key, V);
		if (ULadlePuppet* Puppet = Cast<ULadlePuppet>(W))
		{
			Puppet->SetPin(FCString::Atoi(*Prop.Mid(6)), V);   // fx:pin0, fx:pin1…
			return;
		}
		if (ULadleView* View = Cast<ULadleView>(W))
		{
			View->SetValue(Prop.Mid(3), V);   // fx:cam.p, fx:0.r, fx:0.v.Glow…
			return;
		}
		UMaterialInstanceDynamic* Material = nullptr;
		if (UImage* Image = Cast<UImage>(W))
		{
			Material = Image->GetDynamicMaterial();
		}
		else if (URetainerBox* Box = Cast<URetainerBox>(W))
		{
			Material = Box->GetEffectMaterial();
		}
		if (Material)
		{
			const FName Param(*Prop.Mid(3));
			if (V.Num() > 2) Material->SetVectorParameterValue(Param, FLinearColor(float(V[0]), float(V[1]), float(V[2]), 1.0f));
			else Material->SetScalarParameterValue(Param, float(V[0]));
		}
		return;
	}
	if (Prop == TEXT("tint") && V.Num() > 2)
	{
		Tints.Add(Key, V);
		Tint(W, FLinearColor(float(V[0]), float(V[1]), float(V[2]), 1.0f));
		return;
	}
	FWidgetTransform T = W->GetRenderTransform();
	if (Prop == TEXT("position") && V.Num() > 1) T.Translation = FVector2D(V[0], V[1]);
	else if (Prop == TEXT("scale") && V.Num() > 1) T.Scale = FVector2D(V[0], V[1]);
	else if (Prop == TEXT("rotation")) T.Angle = float(V[0]);
	W->SetRenderTransform(T);
}

void ULadleWidget::Tint(UWidget* Widget, const FLinearColor& Colour)
{
	if (UImage* Image = Cast<UImage>(Widget))
	{
		Image->SetColorAndOpacity(Colour);
	}
	else if (ULadlePuppet* Puppet = Cast<ULadlePuppet>(Widget))
	{
		Puppet->SetColorAndOpacity(Colour);
	}
	else if (ULadleView* View = Cast<ULadleView>(Widget))
	{
		View->SetColorAndOpacity(Colour);
	}
	else if (UPanelWidget* Panel = Cast<UPanelWidget>(Widget))
	{
		for (int32 I = 0; I < Panel->GetChildrenCount(); ++I)
		{
			Tint(Panel->GetChildAt(I), Colour);
		}
	}
}

// Shader values follow the animation that plays: UMG's own tracks move everything else.
void ULadleWidget::Shade(const FString& Animation, double Time)
{
	for (const FLadleCurve& C : Data.Curves)
	{
		const int32 Num = C.Keys.Num() / 3;
		if (C.Anim != Animation || Num == 0)
		{
			continue;
		}
		int32 I = 0;
		while (I + 1 < Num && C.Keys[(I + 1) * 3] <= Time)
		{
			++I;
		}
		double Value = C.Keys[I * 3 + 1];
		if (I + 1 < Num && Time > C.Keys[I * 3] && C.Keys[I * 3 + 2] < 0.5)
		{
			const double Span = FMath::Max(0.000001, C.Keys[I * 3 + 3] - C.Keys[I * 3]);
			Value += (C.Keys[I * 3 + 4] - Value) * (Time - C.Keys[I * 3]) / Span;
		}
		const FString Key = C.Widget + TEXT("|fx:") + C.Param;
		TArray<double> V = Get(Key);
		if (V.IsValidIndex(C.C) && V[C.C] != Value)
		{
			V[C.C] = Value;
			Set(Key, V);
		}
	}
}

// ---------------------------------------------------------------- actions

void ULadleWidget::Fire(int32 Index, const TCHAR* Event)
{
	TArray<FLadleAct> List;
	for (const FLadleAct& A : Data.Buttons[Index].Acts)
	{
		if (A.On == Event)
		{
			List.Add(A);
		}
	}
	if (!List.IsEmpty())
	{
		Run(List, 0);
	}
}

void ULadleWidget::Run(TArray<FLadleAct> List, int32 At)
{
	for (; At < List.Num(); ++At)
	{
		const FLadleAct& A = List[At];
		if (A.Do == TEXT("play"))
		{
			if (A.bWait && !Data.Loops.Contains(A.To) && !Data.PingPong.Contains(A.To))
			{
				if (Play(A.To, [this, List, At]() { Run(List, At + 1); }))
				{
					return;
				}
			}
			else
			{
				Play(A.To);
			}
		}
		else if (A.Do == TEXT("show") || A.Do == TEXT("hide") || A.Do == TEXT("flip"))
		{
			if (UWidget* W = GetWidgetFromName(FName(*A.To)))
			{
				const bool bShow = A.Do == TEXT("flip") ? W->GetVisibility() == ESlateVisibility::Collapsed : A.Do == TEXT("show");
				W->SetVisibility(bShow ? ESlateVisibility::SelfHitTestInvisible : ESlateVisibility::Collapsed);
			}
		}
		else if (A.Do == TEXT("signal"))
		{
			OnSignal.Broadcast(FName(*A.To));
		}
		else if (A.Do == TEXT("recipe"))
		{
			Recipe(A.To);
		}
		else if (A.Do == TEXT("quit"))
		{
			UKismetSystemLibrary::QuitGame(this, GetOwningPlayer(), EQuitPreference::Quit, false);
		}
		else if (A.Do == TEXT("go") && OpenScreen(A.To))
		{
			return;
		}
	}
}

UWidgetAnimation* ULadleWidget::FindAnimation(const FString& Name) const
{
	if (Name.IsEmpty())
	{
		return nullptr;
	}
	for (UClass* C = GetClass(); C; C = C->GetSuperClass())
	{
		if (const UWidgetBlueprintGeneratedClass* G = Cast<UWidgetBlueprintGeneratedClass>(C))
		{
			for (UWidgetAnimation* A : G->Animations)
			{
				if (A && (A->GetName() == Name || A->GetName() == Name + TEXT("_INST")))
				{
					return A;
				}
			}
		}
	}
	return nullptr;
}

bool ULadleWidget::Play(const FString& Name, TFunction<void()> After)
{
	UWidgetAnimation* A = FindAnimation(Name);
	if (!A)
	{
		return false;
	}
	// One animation at a time, like Godot's AnimationPlayer.
	Waiting = nullptr;
	Then = nullptr;
	StopAllAnimations();
	Current = A;
	CurrentName = Name;
	bCurrentRan = false;
	const bool bPingPong = Data.PingPong.Contains(Name);
	const bool bLoop = bPingPong || Data.Loops.Contains(Name);
	if (!bLoop)
	{
		Waiting = A;
		Then = MoveTemp(After);
	}
	PlayAnimation(A, 0.0f, bLoop ? 0 : 1, bPingPong ? EUMGSequencePlayMode::PingPong : EUMGSequencePlayMode::Forward);
	return true;
}

void ULadleWidget::PlayByName(FString Animation)
{
	Play(Animation);
}

void ULadleWidget::OnAnimationFinished_Implementation(const UWidgetAnimation* Animation)
{
	Super::OnAnimationFinished_Implementation(Animation);
	if (Waiting.Get() == Animation && Then)
	{
		TFunction<void()> Next = MoveTemp(Then);
		Then = nullptr;
		Waiting = nullptr;
		Next();
	}
}

// Calls a function of the UI's Recipe script: its component has to be on an actor in the level.
void ULadleWidget::Recipe(const FString& Function)
{
	bool bAnswered = false;
	for (TObjectIterator<UActorComponent> It; It; ++It)
	{
		if (It->GetWorld() != GetWorld() || It->GetClass()->GetName() != Data.Recipe + TEXT("Recipe"))
		{
			continue;
		}
		if (UFunction* F = It->FindFunction(FName(*Function)))
		{
			if (F->NumParms == 0)
			{
				It->ProcessEvent(F, nullptr);
				bAnswered = true;
			}
		}
	}
	if (!bAnswered)
	{
		UE_LOG(LogTemp, Warning, TEXT("Ladle: nothing answers %s. Build the Recipe script and add its component to an actor in your level."), *Function);
	}
}

bool ULadleWidget::OpenScreen(const FString& Name)
{
	const TSoftClassPtr<UUserWidget>* Screen = Screens.Find(Name);
	UClass* Class = Screen ? Screen->LoadSynchronous() : nullptr;
	if (!Class || !GetOwningPlayer())
	{
		UE_LOG(LogTemp, Warning, TEXT("Ladle: the UI %s is not in this project. Export it from Ladle too."), *Name);
		return false;
	}
	if (UUserWidget* Next = CreateWidget<UUserWidget>(GetOwningPlayer(), Class))
	{
		Next->AddToViewport();
		RemoveFromParent();
		return true;
	}
	return false;
}

// ---------------------------------------------------------------- values

void ULadleWidget::SetTextValue(FName Name, FText Text)
{
	for (const FLadleBind& B : Data.Binds)
	{
		if (!B.bBar && FName(*B.Name) == Name)
		{
			if (UTextBlock* T = Cast<UTextBlock>(GetWidgetFromName(FName(*B.Widget))))
			{
				T->SetText(Text);
			}
		}
	}
}

void ULadleWidget::SetBarValue(FName Name, double Value)
{
	for (const FLadleBind& B : Data.Binds)
	{
		if (B.bBar && FName(*B.Name) == Name)
		{
			const FString Key = B.Widget + TEXT("|scale");
			const FString Own = TEXT("bar|") + Key;
			if (!Rest.Contains(Own))
			{
				Rest.Add(Own, Get(Key));
			}
			TArray<double> V = Rest[Own];
			if (V.Num() > 1)
			{
				V[0] *= FMath::Clamp(Value, 0.0, 1.0);
				Set(Key, V);
			}
		}
	}
}

void ULadleWidget::SetShaderValue(FName Layer, FName Value, FLinearColor Colour)
{
	for (const FLadleShader& S : Data.Shaders)
	{
		if (FName(*S.Param) == Value && (FName(*S.Widget) == Layer || FName(*(Layer.ToString() + TEXT("_Shader"))) == FName(*S.Widget)))
		{
			const FString Key = S.Widget + TEXT("|fx:") + S.Param;
			Set(Key, S.V.Num() > 2 ? TArray<double>{ double(Colour.R), double(Colour.G), double(Colour.B) } : TArray<double>{ double(Colour.R) });
		}
	}
}

void ULadleWidget::SetButtonDisabled(FName Button, bool bDisabled)
{
	const int32 I = FindButton(Button);
	if (I != INDEX_NONE && Live[I].Button.IsValid())
	{
		Live[I].Button->SetIsEnabled(!bDisabled);
		Refresh(I);
	}
}

void ULadleWidget::SetButtonOn(FName Button, bool bOn)
{
	const int32 I = FindButton(Button);
	if (I != INDEX_NONE)
	{
		Live[I].bOn = bOn;
		Refresh(I);
	}
}

bool ULadleWidget::IsButtonOn(FName Button) const
{
	const int32 I = FindButton(Button);
	return I != INDEX_NONE && Live[I].bOn;
}
