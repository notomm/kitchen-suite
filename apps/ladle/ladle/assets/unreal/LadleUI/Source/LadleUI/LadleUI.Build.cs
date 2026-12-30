// SPDX-License-Identifier: MIT
using UnrealBuildTool;

public class LadleUI : ModuleRules
{
	public LadleUI(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine", "UMG" });
		PrivateDependencyModuleNames.AddRange(new string[] { "Slate", "SlateCore", "Json", "JsonUtilities", "ProceduralMeshComponent" });
	}
}
