/**
 * Where the theme choice is remembered (localStorage). In its own plain
 * module because the server layout needs the string: imported from the
 * "use client" toggle, it arrives as a client reference and the pre-paint
 * script read localStorage.getItem(undefined).
 */
export const THEME_KEY = "theme";
