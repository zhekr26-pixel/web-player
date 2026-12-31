# Added to the game by the player at startup, so layout can change without a new game pack.
# Story scenes only use the middle of the 480x270 screen, so the page enlarges them to fill
# a tablet and lets the empty sides run off. Menus use the full width and are not enlarged.

init offset = 900

init python:
    if renpy.emscripten:
        import emscripten

        def player_update_fill():
            story = not (store.main_menu or renpy.context()._menu)
            emscripten.run_script("window.playerFill(%s)" % ("true" if story else "false"))

        config.interact_callbacks.append(player_update_fill)

        # Battles repeat their prompt until an action is picked, so skipping would never end.
        def player_stop_skip_in_battle():
            if config.skipping and getattr(store, "player_turn", False) and renpy.get_screen("combat_ui"):
                config.skipping = None

        config.interact_callbacks.append(player_stop_skip_in_battle)

# The page's own menu button offers these actions instead. The screen is emptied rather than
# removed, because saves made earlier bring it back by name.
screen quick_menu():
    variant "touch"
    null

style skip_frame:
    variant "touch"
    xpos 114

style notify_frame:
    variant "touch"
    xpos 114
