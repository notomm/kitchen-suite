// SPDX-License-Identifier: MIT
// Written by Ladle (Kitchen Suite). The same sums as Ladle's core/puppet.js and Godot's Polygon2D with Bone2D nodes.
#include "LadlePuppet.h"

#include "Engine/Texture2D.h"
#include "Framework/Application/SlateApplication.h"
#include "JsonObjectConverter.h"
#include "Rendering/DrawElements.h"
#include "Rendering/RenderingCommon.h"
#include "Rendering/SlateRenderer.h"
#include "Styling/SlateBrush.h"
#include "Widgets/SLeafWidget.h"

class SLadlePuppet : public SLeafWidget
{
public:
	SLATE_BEGIN_ARGS(SLadlePuppet) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs) { SetCanTick(false); }

	virtual FVector2D ComputeDesiredSize(float LayoutScale) const override { return FVector2D(Size); }

	virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect& Culling, FSlateWindowElementList& Out, int32 LayerId, const FWidgetStyle& Style, bool bParentEnabled) const override
	{
		if (Points.IsEmpty() || Triangles.IsEmpty() || !Brush.GetResourceObject())
		{
			return LayerId;
		}
		const FSlateResourceHandle Handle = FSlateApplication::Get().GetRenderer()->GetResourceHandle(Brush);
		const FSlateRenderTransform& ToScreen = Geometry.ToPaintGeometry().GetAccumulatedRenderTransform();
		const FColor Colour = (Tint * Style.GetColorAndOpacityTint()).ToFColor(false);
		TArray<FSlateVertex> Vertices;
		Vertices.Reserve(Points.Num());
		for (int32 I = 0; I < Points.Num(); ++I)
		{
			Vertices.Add(FSlateVertex::Make<ESlateVertexRounding::Disabled>(ToScreen, Points[I], Uvs[I], Colour));
		}
		FSlateDrawElement::MakeCustomVerts(Out, LayerId, Handle, Vertices, Triangles, nullptr, 0, 0);
		return LayerId;
	}

	FSlateBrush Brush;
	FLinearColor Tint = FLinearColor::White;
	FVector2f Size = FVector2f(1.0f, 1.0f);
	TArray<FVector2f> Points;
	TArray<FVector2f> Uvs;
	TArray<SlateIndex> Triangles;
};

TSharedRef<SWidget> ULadlePuppet::RebuildWidget()
{
	Slate = SNew(SLadlePuppet);
	return Slate.ToSharedRef();
}

void ULadlePuppet::ReleaseSlateResources(bool bReleaseChildren)
{
	Super::ReleaseSlateResources(bReleaseChildren);
	Slate.Reset();
}

void ULadlePuppet::SynchronizeProperties()
{
	Super::SynchronizeProperties();
	if (Read != Mesh)
	{
		Read = Mesh;
		Data = FLadleMesh();
		FJsonObjectConverter::JsonObjectStringToUStruct(Mesh, &Data, 0, 0);
	}
	Push();
}

void ULadlePuppet::SetColorAndOpacity(FLinearColor InColorAndOpacity)
{
	ColorAndOpacity = InColorAndOpacity;
	if (Slate.IsValid())
	{
		Slate->Tint = ColorAndOpacity;
		Slate->Invalidate(EInvalidateWidgetReason::Paint);
	}
}

void ULadlePuppet::MovePin(int32 Pin, FVector2D Move, double Turn)
{
	SetPin(Pin, { Move.X, Move.Y, Turn });
}

void ULadlePuppet::SetPin(int32 Pin, const TArray<double>& Value)
{
	if (Pin < 0 || Value.Num() < 3 || !Data.D.IsValidIndex(Pin * 3 + 2))
	{
		return;
	}
	for (int32 C = 0; C < 3; ++C)
	{
		Data.D[Pin * 3 + C] = Value[C];
	}
	Push();
}

void ULadlePuppet::Push()
{
	const int32 Num = Data.V.Num() / 2;
	const int32 Pins = Data.P.Num() / 2;
	if (!Slate.IsValid() || Num == 0 || Data.W.Num() < Num * 8 || Data.D.Num() < Pins * 3)
	{
		return;
	}
	FVector2f Size(1.0f, 1.0f);
	for (int32 I = 0; I < Num; ++I)
	{
		Size.X = FMath::Max(Size.X, float(Data.V[I * 2]));
		Size.Y = FMath::Max(Size.Y, float(Data.V[I * 2 + 1]));
	}
	Slate->Size = Size;
	Slate->Tint = ColorAndOpacity;
	if (Slate->Brush.GetResourceObject() != Picture)
	{
		Slate->Brush.SetResourceObject(Picture);
	}
	Slate->Points.SetNum(Num);
	Slate->Uvs.SetNum(Num);
	for (int32 I = 0; I < Num; ++I)
	{
		const double X = Data.V[I * 2];
		const double Y = Data.V[I * 2 + 1];
		double A = 0.0;
		double B = 0.0;
		for (int32 K = 0; K < 4; ++K)
		{
			const int32 Pin = int32(Data.W[I * 8 + K * 2]);
			const double Weight = Data.W[I * 8 + K * 2 + 1];
			if (Weight <= 0.0 || Pin < 0 || Pin >= Pins)
			{
				continue;
			}
			const double Px = Data.P[Pin * 2];
			const double Py = Data.P[Pin * 2 + 1];
			const double C = FMath::Cos(Data.D[Pin * 3 + 2]);
			const double S = FMath::Sin(Data.D[Pin * 3 + 2]);
			A += Weight * (C * (X - Px) - S * (Y - Py) + Px + Data.D[Pin * 3]);
			B += Weight * (S * (X - Px) + C * (Y - Py) + Py + Data.D[Pin * 3 + 1]);
		}
		Slate->Points[I] = FVector2f(float(A), float(B));
		Slate->Uvs[I] = FVector2f(float(X / Size.X), float(Y / Size.Y));
	}
	Slate->Triangles.SetNum(Data.T.Num());
	for (int32 I = 0; I < Data.T.Num(); ++I)
	{
		Slate->Triangles[I] = SlateIndex(FMath::Clamp(Data.T[I], 0, Num - 1));
	}
	Slate->Invalidate(EInvalidateWidgetReason::Paint);
}
