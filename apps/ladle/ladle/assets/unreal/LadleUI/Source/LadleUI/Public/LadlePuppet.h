// SPDX-License-Identifier: MIT
// Written by Ladle (Kitchen Suite): a picture that pins bend like rubber. Exporting again replaces this file.
#pragma once

#include "CoreMinimal.h"
#include "Components/Widget.h"
#include "LadlePuppet.generated.h"

class SLadlePuppet;
class UTexture2D;

/** V: x, y of every corner. T: three corners for every triangle. W: four times pin, weight for every corner. P: x, y of every pin. D: move x, move y, turn of every pin. */
USTRUCT()
struct FLadleMesh
{
	GENERATED_BODY()
	UPROPERTY() TArray<double> V;
	UPROPERTY() TArray<int32> T;
	UPROPERTY() TArray<double> W;
	UPROPERTY() TArray<double> P;
	UPROPERTY() TArray<double> D;
};

UCLASS()
class LADLEUI_API ULadlePuppet : public UWidget
{
	GENERATED_BODY()

public:
	UPROPERTY(EditAnywhere, Category = "Ladle") TObjectPtr<UTexture2D> Picture;
	/** The mesh and its pins, written by Ladle. */
	UPROPERTY(EditAnywhere, Category = "Ladle", meta = (MultiLine = "true")) FString Mesh;
	UPROPERTY(EditAnywhere, Category = "Ladle") FLinearColor ColorAndOpacity = FLinearColor::White;

	UFUNCTION(BlueprintCallable, Category = "Ladle") void SetColorAndOpacity(FLinearColor InColorAndOpacity);
	/** Moves a pin (0 is the first one) from where it was drawn, in pixels, and turns it, in radians. */
	UFUNCTION(BlueprintCallable, Category = "Ladle") void MovePin(int32 Pin, FVector2D Move, double Turn);
	void SetPin(int32 Pin, const TArray<double>& Value);

	virtual void SynchronizeProperties() override;
	virtual void ReleaseSlateResources(bool bReleaseChildren) override;

protected:
	virtual TSharedRef<SWidget> RebuildWidget() override;

private:
	TSharedPtr<SLadlePuppet> Slate;
	FLadleMesh Data;
	FString Read;
	void Push();
};
