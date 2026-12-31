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

# In the empty strip right of the picture, inside what stays visible at 4:3 (x 60 to 420).
screen quick_menu():
    variant "touch"

    zorder 100

    if quick_menu:

        vbox:
            style_prefix "player_quick"

            xpos 370
            ypos 92

            textbutton _("Назад") action Rollback()
            textbutton _("Пропуск") action Skip() alternate Skip(fast=True, confirm=True)
            textbutton _("Авто") action Preference("auto-forward", "toggle")
            textbutton _("Меню") action ShowMenu()

style player_quick_button is quick_button:
    xysize (48, 24)
    padding (0, 0)

style player_quick_button_text is quick_button_text:
    size 9
    layout "nobreak"
    xalign 0.5
    yalign 0.5

style skip_frame:
    variant "touch"
    xpos 114

style notify_frame:
    variant "touch"
    xpos 114
