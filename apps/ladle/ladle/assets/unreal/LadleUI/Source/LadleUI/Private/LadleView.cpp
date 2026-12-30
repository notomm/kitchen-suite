// SPDX-License-Identifier: MIT
// Written by Ladle (Kitchen Suite). The models stand far below the level, only this camera sees them, and their materials work out their own light:
// nothing in the level changes how they look, and they change nothing in the level.
#include "LadleView.h"

#include "Components/SceneCaptureComponent2D.h"
#include "Components/SceneComponent.h"
#include "Engine/Texture2D.h"
#include "Engine/TextureRenderTarget2D.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "JsonObjectConverter.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/Base64.h"
#include "ProceduralMeshComponent.h"
#include "Widgets/Images/SImage.h"

namespace
{
	// Godot: X right, Y up, the camera looks along -Z. Unreal: X forward, Y right, Z up.
	FVector ToUnreal(const FVector& V)
	{
		return FVector(-V.Z, V.X, V.Y);
	}

	// Godot's order: around Z, then X, then Y.
	FVector TurnBy(const FVector& R, const FVector& V)
	{
		const double Cx = FMath::Cos(R.X), Sx = FMath::Sin(R.X), Cy = FMath::Cos(R.Y), Sy = FMath::Sin(R.Y), Cz = FMath::Cos(R.Z), Sz = FMath::Sin(R.Z);
		const FVector A(Cz * V.X - Sz * V.Y, Sz * V.X + Cz * V.Y, V.Z);
		const FVector B(A.X, Cx * A.Y - Sx * A.Z, Sx * A.Y + Cx * A.Z);
		return FVector(Cy * B.X + Sy * B.Z, B.Y, Cy * B.Z - Sy * B.X);
	}

	FQuat QuatOf(const FVector& R)
	{
		return FMatrix(ToUnreal(TurnBy(R, FVector(0.0, 0.0, -1.0))), ToUnreal(TurnBy(R, FVector(1.0, 0.0, 0.0))), ToUnreal(TurnBy(R, FVector(0.0, 1.0, 0.0))), FVector::ZeroVector).ToQuat();
	}

	FLinearColor Four(const FVector& V, double W)
	{
		return FLinearColor(float(V.X), float(V.Y), float(V.Z), float(W));
	}

	FVector Three(const TArray<double>& V)
	{
		return V.Num() > 2 ? FVector(V[0], V[1], V[2]) : FVector::ZeroVector;
	}
}

/** The camera only films while somebody looks. */
class SLadleView : public SImage
{
public:
	SLATE_BEGIN_ARGS(SLadleView) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs, const FSlateBrush* InBrush)
	{
		SImage::Construct(SImage::FArguments().Image(InBrush));
		ForceVolatile(true);
	}

	virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect& Culling, FSlateWindowElementList& Out, int32 LayerId, const FWidgetStyle& Style, bool bParentEnabled) const override
	{
		if (USceneCaptureComponent2D* Camera = Eye.Get())
		{
			Camera->CaptureSceneDeferred();
		}
		return SImage::OnPaint(Args, Geometry, Culling, Out, LayerId, Style, bParentEnabled);
	}

	TWeakObjectPtr<USceneCaptureComponent2D> Eye;
};

TSharedRef<SWidget> ULadleView::RebuildWidget()
{
	Slate = SNew(SLadleView, &Brush);
	return Slate.ToSharedRef();
}

void ULadleView::ReleaseSlateResources(bool bReleaseChildren)
{
	Super::ReleaseSlateResources(bReleaseChildren);
	Slate.Reset();
	Clear();
}

void ULadleView::BeginDestroy()
{
	Clear();
	Super::BeginDestroy();
}

void ULadleView::Clear()
{
	if (AActor* Actor = Stage.Get())
	{
		Actor->Destroy();
	}
	Stage = nullptr;
	Eye = nullptr;
	Bodies.Reset();
	Looks.Reset();
	LookOwner.Reset();
	Shown = nullptr;
	Target = nullptr;
	bLate = false;
}

AActor* ULadleView::GetStage() const
{
	return Stage.Get();
}

void ULadleView::SynchronizeProperties()
{
	Super::SynchronizeProperties();
	if (!Slate.IsValid())
	{
		return;
	}
	if (IsDesignTime() || (!Stage.IsValid() && !Build()))
	{
		Brush.SetResourceObject(Picture);
		if (Picture)
		{
			Brush.ImageSize = FVector2D(Picture->GetSizeX(), Picture->GetSizeY());
		}
	}
	Slate->SetColorAndOpacity(ColorAndOpacity);
	Slate->Invalidate(EInvalidateWidgetReason::Paint);
}

void ULadleView::SetColorAndOpacity(FLinearColor InColorAndOpacity)
{
	ColorAndOpacity = InColorAndOpacity;
	if (Slate.IsValid())
	{
		Slate->SetColorAndOpacity(ColorAndOpacity);
	}
}

bool ULadleView::Build()
{
	UWorld* World = GetWorld();
	if (!World || !World->IsGameWorld() || !Film || Scene.IsEmpty())
	{
		return false;
	}
	Data = FLadleStage();
	if (!FJsonObjectConverter::JsonObjectStringToUStruct(Scene, &Data, 0, 0))
	{
		return false;
	}
	for (const FLadleStageValue& Value : Data.Values)
	{
		if (!Now.Contains(Value.K))   // what the game changed before stays
		{
			Now.Add(Value.K, Value.V);
		}
	}

	static int32 Count = 0;
	const FVector Place(double(Count++ % 64) * 20000.0, 0.0, -500000.0);
	FActorSpawnParameters Spawn;
	Spawn.ObjectFlags |= RF_Transient;
	Spawn.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	AActor* Actor = World->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Spawn);
	if (!Actor)
	{
		return false;
	}
	Stage = Actor;
	USceneComponent* Root = NewObject<USceneComponent>(Actor);
	Actor->SetRootComponent(Root);
	Root->RegisterComponent();
	Actor->SetActorLocation(Place);

	Bodies.SetNum(Data.Objs.Num());
	for (int32 I = 0; I < Data.Objs.Num(); ++I)
	{
		const FLadleStageObject& Object = Data.Objs[I];
		if (Object.Kind != 0)
		{
			continue;
		}
		UProceduralMeshComponent* Body = NewObject<UProceduralMeshComponent>(Actor);
		Body->SetupAttachment(Root);
		Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Body->SetCastShadow(false);
		Body->SetVisibleInSceneCaptureOnly(true);
		Body->SetVisibility(Object.bOn);
		Body->RegisterComponent();
		Bodies[I] = Body;
		for (int32 S = 0; S < Object.Parts.Num(); ++S)
		{
			const FLadleStagePart& Part = Object.Parts[S];
			TArray<uint8> Corners, Faces;
			if (!Data.Meshes.IsValidIndex(Part.Mesh) || !FBase64::Decode(Data.Meshes[Part.Mesh].V, Corners) || !FBase64::Decode(Data.Meshes[Part.Mesh].I, Faces))
			{
				continue;
			}
			const int32 Num = Corners.Num() / 28;
			TArray<FVector> Points, Normals;
			TArray<FVector2D> Uvs;
			TArray<FColor> Colours;
			TArray<int32> Triangles;
			Points.Reserve(Num);
			Normals.Reserve(Num);
			Uvs.Reserve(Num);
			Colours.Reserve(Num);
			for (int32 K = 0; K < Num; ++K)
			{
				const uint8* At = Corners.GetData() + K * 28;
				float P[3], Uv[2];
				FMemory::Memcpy(P, At, 12);
				FMemory::Memcpy(Uv, At + 16, 8);
				const int8* N = reinterpret_cast<const int8*>(At + 12);
				Points.Add(FVector(P[0], P[1], P[2]));
				Normals.Add(FVector(N[0], N[1], N[2]).GetSafeNormal());
				Uvs.Add(FVector2D(Uv[0], Uv[1]));
				Colours.Add(FColor(At[24], At[25], At[26], At[27]));
			}
			Triangles.SetNumUninitialized(Faces.Num() / 4);
			FMemory::Memcpy(Triangles.GetData(), Faces.GetData(), Triangles.Num() * 4);
			Body->CreateMeshSection(S, Points, Triangles, Normals, Uvs, Colours, TArray<FProcMeshTangent>(), false);
			if (Materials.IsValidIndex(Part.Mat) && Materials[Part.Mat])
			{
				UMaterialInstanceDynamic* Look = UMaterialInstanceDynamic::Create(Materials[Part.Mat], this);
				Body->SetMaterial(S, Look);
				Looks.Add(Look);
				LookOwner.Add(I);
			}
		}
	}

	const double Scale = Data.Px > 1 ? 1.0 / Data.Px : double(Sharpness);
	Target = NewObject<UTextureRenderTarget2D>(this);
	Target->RenderTargetFormat = RTF_RGBA16f;
	Target->ClearColor = FLinearColor(0.0f, 0.0f, 0.0f, 1.0f);
	Target->bAutoGenerateMips = false;
	Target->Filter = Data.Px > 1 ? TF_Nearest : TF_Bilinear;
	Target->InitAutoFormat(uint32(FMath::Clamp(FMath::RoundToInt(Data.W * Scale), 1, 4096)), uint32(FMath::Clamp(FMath::RoundToInt(Data.H * Scale), 1, 4096)));
	Target->UpdateResourceImmediate(true);

	USceneCaptureComponent2D* Camera = NewObject<USceneCaptureComponent2D>(Actor);
	Camera->SetupAttachment(Root);
	Camera->bCaptureEveryFrame = false;
	Camera->bCaptureOnMovement = false;
	Camera->bAlwaysPersistRenderingState = true;
	Camera->PrimitiveRenderMode = ESceneCapturePrimitiveRenderMode::PRM_UseShowOnlyList;
	Camera->ShowOnlyActors.Add(Actor);
	Camera->CaptureSource = ESceneCaptureSource::SCS_SceneColorHDR;   // light in RGB, what is left of the background in A
	Camera->TextureTarget = Target;
	Camera->bOverride_CustomNearClippingPlane = true;
	Camera->CustomNearClippingPlane = 1.0f;
	Camera->ShowFlags.SetAtmosphere(false);
	Camera->ShowFlags.SetFog(false);
	Camera->ShowFlags.SetCloud(false);
	Camera->ShowFlags.SetMotionBlur(false);
	Camera->ShowFlags.SetAntiAliasing(false);
	Camera->ShowFlags.SetEyeAdaptation(false);
	Camera->ShowFlags.SetDynamicShadows(false);
	Camera->RegisterComponent();
	Eye = Camera;

	Shown = UMaterialInstanceDynamic::Create(Film, this);
	Shown->SetTextureParameterValue(TEXT("Picture"), Target);
	Brush.SetResourceObject(Shown);
	Brush.ImageSize = FVector2D(Data.W, Data.H);
	Slate->Eye = Camera;
	Push();
	return true;
}

FVector ULadleView::Get(const FString& Key, const FVector& Default) const
{
	const TArray<double>* Value = Now.Find(Key);
	if (!Value || Value->IsEmpty())
	{
		return Default;
	}
	return FVector((*Value)[0], Value->Num() > 1 ? (*Value)[1] : 0.0, Value->Num() > 2 ? (*Value)[2] : 0.0);
}

void ULadleView::SetValue(FString Key, const TArray<double>& Value)
{
	Now.Add(Key, Value);
	Later();
}

// Many values change in one frame: they go to the 3D together.
void ULadleView::Later()
{
	if (bLate || !Slate.IsValid() || !Stage.IsValid())
	{
		return;
	}
	bLate = true;
	Slate->RegisterActiveTimer(0.0f, FWidgetActiveTimerDelegate::CreateWeakLambda(this, [this](double, float)
	{
		bLate = false;
		Push();
		return EActiveTimerReturnType::Stop;
	}));
}

void ULadleView::Push()
{
	USceneCaptureComponent2D* Camera = Eye.Get();
	if (!Camera)
	{
		return;
	}
	const FVector CamP = Get(TEXT("cam.p"), FVector(0.0, 0.0, 4.0));
	const FVector CamR = Get(TEXT("cam.r"), FVector::ZeroVector);
	const double Wide = Data.W / FMath::Max(1.0, Data.H);
	const bool bFlat = Data.Ortho > 0.0;
	const double Half = bFlat ? Data.Ortho * 0.5 : FMath::Tan(FMath::DegreesToRadians(FMath::Clamp(Get(TEXT("cam.fov"), FVector(50.0)).X, 1.0, 175.0)) * 0.5);
	Camera->SetRelativeLocationAndRotation(ToUnreal(CamP) * 100.0, QuatOf(CamR));
	Camera->ProjectionType = bFlat ? ECameraProjectionMode::Orthographic : ECameraProjectionMode::Perspective;
	if (bFlat)
	{
		Camera->OrthoWidth = float(Data.Ortho * Wide * 100.0);
	}
	else
	{
		Camera->FOVAngle = float(FMath::RadiansToDegrees(FMath::Atan(Half * Wide)) * 2.0);   // Godot keeps the height, Unreal the width
	}

	TArray<TPair<FName, FLinearColor>> Shared;
	Shared.Emplace(TEXT("LadleCamX"), Four(TurnBy(CamR, FVector(1.0, 0.0, 0.0)), 0.0));
	Shared.Emplace(TEXT("LadleCamY"), Four(TurnBy(CamR, FVector(0.0, 1.0, 0.0)), 0.0));
	Shared.Emplace(TEXT("LadleCamZ"), Four(TurnBy(CamR, FVector(0.0, 0.0, 1.0)), 0.0));
	Shared.Emplace(TEXT("LadleCamP"), Four(CamP, 0.0));
	Shared.Emplace(TEXT("LadleLens"), Four(FVector(Half * Wide, Half, bFlat ? 1.0 : 0.0), 0.0));
	Shared.Emplace(TEXT("LadleScreen"), Four(FVector(Data.W / FMath::Max(1, Data.Px), Data.H / FMath::Max(1, Data.Px), 0.0), 0.0));
	Shared.Emplace(TEXT("LadleAmb"), Four(Three(Data.Amb), 0.0));
	int32 Lights = 0;
	for (int32 I = 0; I < Data.Objs.Num() && Lights < 8; ++I)
	{
		const FLadleStageObject& Object = Data.Objs[I];
		if (Object.Kind == 0 || !Object.bOn)
		{
			continue;
		}
		const FString Id = FString::FromInt(I);
		const FVector Turn = Get(Id + TEXT(".r"), FVector::ZeroVector);
		const FVector Back = TurnBy(Turn, FVector(0.0, 0.0, 1.0));
		const FString Name = TEXT("LadleL") + FString::FromInt(Lights++);
		Shared.Emplace(FName(*(Name + TEXT("P"))), Four(Object.Kind == 1 ? Back : Get(Id + TEXT(".p"), FVector::ZeroVector), double(Object.Kind - 1)));
		Shared.Emplace(FName(*(Name + TEXT("C"))), Four(Three(Object.Color) * Get(Id + TEXT(".e"), FVector(1.0)).X, Object.Range));
		Shared.Emplace(FName(*(Name + TEXT("S"))), Four(-Back, Object.Cone));
	}

	for (int32 I = 0; I < Bodies.Num(); ++I)
	{
		if (USceneComponent* Body = Bodies[I].Get())
		{
			const FString Id = FString::FromInt(I);
			const FVector Size = Get(Id + TEXT(".s"), FVector::OneVector);
			Body->SetRelativeTransform(FTransform(QuatOf(Get(Id + TEXT(".r"), FVector::ZeroVector)), ToUnreal(Get(Id + TEXT(".p"), FVector::ZeroVector)) * 100.0, FVector(Size.Z, Size.X, Size.Y)));
		}
	}
	for (int32 L = 0; L < Looks.Num(); ++L)
	{
		UMaterialInstanceDynamic* Look = Looks[L];
		const FString Id = FString::FromInt(LookOwner[L]);
		const FVector Turn = Get(Id + TEXT(".r"), FVector::ZeroVector);
		const FVector Size = Get(Id + TEXT(".s"), FVector::OneVector);
		for (const TPair<FName, FLinearColor>& Pair : Shared)
		{
			Look->SetVectorParameterValue(Pair.Key, Pair.Value);
		}
		Look->SetScalarParameterValue(TEXT("LadleLights"), float(Lights));
		Look->SetVectorParameterValue(TEXT("LadleObX"), Four(TurnBy(Turn, FVector(1.0, 0.0, 0.0)) * Size.X, 0.0));
		Look->SetVectorParameterValue(TEXT("LadleObY"), Four(TurnBy(Turn, FVector(0.0, 1.0, 0.0)) * Size.Y, 0.0));
		Look->SetVectorParameterValue(TEXT("LadleObZ"), Four(TurnBy(Turn, FVector(0.0, 0.0, 1.0)) * Size.Z, 0.0));
		Look->SetVectorParameterValue(TEXT("LadleObP"), Four(Get(Id + TEXT(".p"), FVector::ZeroVector), 0.0));
		const FString Start = Id + TEXT(".v.");
		for (const TPair<FString, TArray<double>>& Pair : Now)
		{
			if (!Pair.Key.StartsWith(Start))
			{
				continue;
			}
			const FName Param(*Pair.Key.Mid(Start.Len()));
			if (Pair.Value.Num() > 2)
			{
				Look->SetVectorParameterValue(Param, Four(Three(Pair.Value), 1.0));
			}
			else if (Pair.Value.Num() > 0)
			{
				Look->SetScalarParameterValue(Param, float(Pair.Value[0]));
			}
		}
	}
}
