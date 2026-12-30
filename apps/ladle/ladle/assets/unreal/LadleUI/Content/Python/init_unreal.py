# SPDX-License-Identifier: MIT
# Adds Tools > Import from Ladle to the editor.
import unreal


def _menu():
    menus = unreal.ToolMenus.get()
    tools = menus.extend_menu("LevelEditor.MainMenu.Tools")
    entry = unreal.ToolMenuEntry(name="LadleImport", type=unreal.MultiBlockType.MENU_ENTRY)
    entry.set_label("Import from Ladle")
    entry.set_tool_tip("Makes or updates the Widget Blueprints that Ladle exported into this project")
    entry.set_string_command(unreal.ToolMenuStringCommandType.PYTHON, "", "import importlib, ladle_import; importlib.reload(ladle_import); ladle_import.run()")
    tools.add_section("Ladle", "Kitchen Suite")
    tools.add_menu_entry("Ladle", entry)
    menus.refresh_all_widgets()


if not (hasattr(unreal, "is_running_commandlet") and unreal.is_running_commandlet()):
    _menu()
