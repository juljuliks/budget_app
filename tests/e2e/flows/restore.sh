# 9.9.3: the copy in Download (a database of v1.0.141: an older copy is taken and migrated); after — the database it
# replaced is kept next to it.
source "$(dirname "$0")/common/hook.sh"
COPY=/sdcard/Download/budget-e2e-copy.db
case "$1" in
  before)
    $ADB shell rm -f "$COPY"
    $ADB push tests/e2e/fixtures/v1.0.141.db "$COPY" >/dev/null
    ;;
  after)
    $ADB shell rm -f "$COPY"
    $ADB shell test -f "$DB.before-restore" || { echo "the replaced database isn't kept ($DB.before-restore)" >&2; exit 1; }
    $ADB shell rm -f "$DB.before-restore"
    ;;
esac
