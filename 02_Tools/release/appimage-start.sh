#!/bin/sh
# AppRun of VERA's AppImage. electron-builder's own script turns the Chromium sandbox off where user
# namespaces are refused; this one keeps it and explains why VERA cannot start.
glibc_needed=2.34
: "${APPDIR:=$(dirname -- "$(readlink -f -- "$0")")}"
bin="$APPDIR/@executable@"

language=${LC_ALL:-${LC_MESSAGES:-${LANG:-en}}}

old_glibc() {
  case $language in
    ro*) echo "VERA are nevoie de glibc $glibc_needed sau mai nou (de exemplu Ubuntu 22.04, Debian 12 sau RHEL 9). Acest calculator are glibc $1." ;;
    de*) echo "VERA benötigt glibc $glibc_needed oder neuer (zum Beispiel Ubuntu 22.04, Debian 12 oder RHEL 9). Dieser Computer hat glibc $1." ;;
    fr*) echo "VERA nécessite glibc $glibc_needed ou une version plus récente (par exemple Ubuntu 22.04, Debian 12 ou RHEL 9). Cet ordinateur a glibc $1." ;;
    *) echo "VERA needs glibc $glibc_needed or newer (for example Ubuntu 22.04, Debian 12 or RHEL 9). This computer has glibc $1." ;;
  esac
}

no_namespaces() {
  case $language in
    ro*) echo "VERA nu a putut porni: acest Linux nu permite unui AppImage să folosească spații de nume de utilizator, de care are nevoie izolarea ferestrelor VERA. Instalează pachetul .deb al VERA sau permite „userns” pentru acest AppImage în AppArmor." ;;
    de*) echo "VERA konnte nicht starten: Dieses Linux erlaubt einem AppImage keine Benutzer-Namensräume, die VERA zur Isolierung seiner Fenster braucht. Installieren Sie das .deb-Paket von VERA oder erlauben Sie „userns“ für dieses AppImage in AppArmor." ;;
    fr*) echo "VERA n’a pas pu démarrer : ce Linux n’autorise pas un AppImage à utiliser les espaces de noms utilisateur, nécessaires à l’isolation des fenêtres de VERA. Installez le paquet .deb de VERA ou autorisez « userns » pour cet AppImage dans AppArmor." ;;
    *) echo "VERA could not start: this Linux does not let an AppImage use user namespaces, which VERA needs to isolate its windows. Install VERA's .deb package, or allow \"userns\" for this AppImage in AppArmor." ;;
  esac
}

explain() {
  printf '%s\n' "$1" >&2
  [ -t 2 ] && return
  if command -v zenity >/dev/null 2>&1; then
    zenity --error --no-markup --title VERA --width 480 --text "$1" >/dev/null 2>&1
  elif command -v kdialog >/dev/null 2>&1; then
    kdialog --title VERA --error "$1" >/dev/null 2>&1
  fi
}

glibc=$(getconf GNU_LIBC_VERSION 2>/dev/null | cut -d ' ' -f 2)
if [ -n "$glibc" ] && [ "$(printf '%s\n' "$glibc_needed" "$glibc" | sort -V | head -n 1)" != "$glibc_needed" ]; then
  explain "$(old_glibc "$glibc")"
  exit 1
fi

refused=
if command -v unshare >/dev/null 2>&1 && ! unshare -Ur true 2>/dev/null; then refused=1; fi

start() {
  export PATH="$APPDIR:$APPDIR/usr/sbin${PATH:+:$PATH}"
  export XDG_DATA_DIRS="$APPDIR/usr/share${XDG_DATA_DIRS:+:$XDG_DATA_DIRS}:/usr/share/gnome:/usr/local/share:/usr/share"
  export LD_LIBRARY_PATH="$APPDIR/usr/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  export GSETTINGS_SCHEMA_DIR="$APPDIR/usr/share/glib-2.0/schemas${GSETTINGS_SCHEMA_DIR:+:$GSETTINGS_SCHEMA_DIR}"
  exec "$bin" "$@"
}

[ -n "$refused" ] || start "$@"

started=$(date +%s)
# In a subshell, so that the message tools do not load the libraries of the AppImage.
(start "$@") &
vera=$!
trap 'kill -TERM "$vera" 2>/dev/null' TERM HUP INT
wait "$vera"
status=$?
# A signal to this script ends only the first wait.
while kill -0 "$vera" 2>/dev/null; do
  wait "$vera"
  status=$?
done
# Without its sandbox Chromium ends itself at once with SIGTRAP (133) or SIGABRT (134).
if { [ "$status" -eq 133 ] || [ "$status" -eq 134 ]; } && [ $(($(date +%s) - started)) -lt 15 ]; then
  explain "$(no_namespaces)"
fi
exit "$status"
