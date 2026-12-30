// SPDX-License-Identifier: MIT
// Written by Ladle (Kitchen Suite): real 3D inside a UI. Exporting again replaces this file.
#pragma once

#include "CoreMinimal.h"
#include "Components/Widget.h"
#include "Styling/SlateBrush.h"
#include "LadleView.generated.h"

class AActor;
class SLadleView;
class UMaterialInstanceDynamic;
class UMaterialInterface;
class USceneCaptureComponent2D;
class USceneComponent;
class UTexture2D;
class UTextureRenderTarget2D;

/** V: 28 bytes for every corner (place, direction, place in the picture, colour). I: three corners for every triangle. Both are Base64. */
USTRUCT()
struct FLadleStageMesh
{
	GENERATED_BODY()
	UPROPERTY() FString V;
	UPROPERTY() FString I;
};

USTRUCT()
struct FLadleStagePart
{
	GENERATED_BODY()
	UPROPERTY() int32 Mesh = 0;
	UPROPERTY() int32 Mat = 0;
};

/** Kind: 0 a model, 1 a sun, 2 a lamp, 3 a spotlight. */
USTRUCT()
struct FLadleStageObject
{
	GENERATED_BODY()
	UPROPERTY() int32 Kind = 0;
	UPROPERTY() bool bOn = true;
	UPROPERTY() TArray<double> Color;
	UPROPERTY() double Range = 0.0;
	UPROPERTY() double Cone = 0.0;
	UPROPERTY() TArray<FLadleStagePart> Parts;
};

/** K: cam.p, cam.r, cam.fov, 0.p, 0.r, 0.s, 0.e, 0.v.<value of its look>. Places are in metres and turns in radians, with Godot's axes. */
USTRUCT()
struct FLadleStageValue
{
	GENERATED_BODY()
	UPROPERTY() FString K;
	UPROPERTY() TArray<double> V;
};

USTRUCT()
struct FLadleStage
{
	GENERATED_BODY()
	UPROPERTY() double W = 100.0;
	UPROPERTY() double H = 100.0;
	UPROPERTY() int32 Px = 1;
	UPROPERTY() double Ortho = 0.0;
	UPROPERTY() TArray<double> Amb;
	UPROPERTY() TArray<FLadleStageObject> Objs;
	UPROPERTY() TArray<FLadleStageMesh> Meshes;
	UPROPERTY() TArray<FLadleStageValue> Values;
};

UCLASS()
class LADLEUI_API ULadleView : public UWidget
{
	GENERATED_BODY()

public:
	/** The models, lights and camera, written by Ladle. */
	UPROPERTY(EditAnywhere, Category = "Ladle", meta = (MultiLine = "true")) FString Scene;
	UPROPERTY(EditAnywhere, Category = "Ladle") TArray<TObjectPtr<UMaterialInterface>> Materials;
	/** Shows what the camera sees. */
	UPROPERTY(EditAnywhere, Category = "Ladle") TObjectPtr<UMaterialInterface> Film;
	/** What you see in the Widget Designer: the 3D runs in the game. */
	UPROPERTY(EditAnywhere, Category = "Ladle") TObjectPtr<UTexture2D> Picture;
	UPROPERTY(EditAnywhere, Category = "Ladle") FLinearColor ColorAndOpacity = FLinearColor::White;
	/** How many times sharper than the design the 3D is drawn: 2 also smooths its edges. */
	UPROPERTY(EditAnywhere, Category = "Ladle", meta = (ClampMin = "0.25", ClampMax = "4")) float Sharpness = 2.0f;

	UFUNCTION(BlueprintCallable, Category = "Ladle") void SetColorAndOpacity(FLinearColor InColorAndOpacity);
	/** Changes a value: cam.p, cam.r, cam.fov, or an object's number and p, r, s (0.r), e (a light) or v.<value of its look>. Metres and radians, with Godot's axes. */
	UFUNCTION(BlueprintCallable, Category = "Ladle") void SetValue(FString Key, const TArray<double>& Value);
	/** The actor that holds the 3D, to add your own things to it. Empty in the Widget Designer. */
	UFUNCTION(BlueprintPure, Category = "Ladle") AActor* GetStage() const;

	virtual void SynchronizeProperties() override;
	virtual void ReleaseSlateResources(bool bReleaseChildren) override;
	virtual void BeginDestroy() override;

protected:
	virtual TSharedRef<SWidget> RebuildWidget() override;

private:
	TSharedPtr<SLadleView> Slate;
	FSlateBrush Brush;
	FLadleStage Data;
	TMap<FString, TArray<double>> Now;
	TWeakObjectPtr<AActor> Stage;
	bool bLate = false;
	UPROPERTY(Transient) TObjectPtr<UTextureRenderTarget2D> Target;
	UPROPERTY(Transient) TObjectPtr<UMaterialInstanceDynamic> Shown;
	UPROPERTY(Transient) TArray<TObjectPtr<UMaterialInstanceDynamic>> Looks;
	TArray<int32> LookOwner;
	TArray<TWeakObjectPtr<USceneComponent>> Bodies;
	TWeakObjectPtr<USceneCaptureComponent2D> Eye;

	bool Build();
	void Clear();
	void Push();
	void Later();
	FVector Get(const FString& Key, const FVector& Default) const;
};
