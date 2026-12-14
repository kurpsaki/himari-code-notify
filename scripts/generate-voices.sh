#!/usr/bin/env bash
# =============================================================================
# scripts/generate-voices.sh
# -----------------------------------------------------------------------------
# ローカルで起動している VOICEVOX エンジンに HTTP リクエストを投げ、
# assets/ 以下に通知用 WAV ファイルを生成するスクリプト。
#
# 前提:
#   - VOICEVOX エディタ or 単体エンジンがローカルで起動している
#     (デフォルト: http://127.0.0.1:50021)
#   - curl がインストールされている
#   - jq があると便利だが必須ではない (このスクリプトでは使わない)
#
# 使い方:
#   1. VOICEVOX を起動する
#   2. このスクリプトを実行する
#        bash scripts/generate-voices.sh
#   3. assets/*.wav が上書き生成される
#
# キャラやフレーズを変えたい場合は下記の変数を編集してください。
# =============================================================================

set -euo pipefail

# ---- 設定 -------------------------------------------------------------------

# VOICEVOX エンジンのエンドポイント
VOICEVOX_HOST="${VOICEVOX_HOST:-http://127.0.0.1:50021}"

# スピーカー ID
#   14 : 冥鳴ひまり (ノーマル)   <- 既定値 (本リポジトリは himari ノーマルのみ対応)
#   詳細は http://127.0.0.1:50021/speakers を参照
SPEAKER_ID="${SPEAKER_ID:-14}"

# 出力先ディレクトリ (このスクリプトから見た相対パス)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ASSETS_DIR="${SCRIPT_DIR}/../assets"

# ファイル名 -> 読み上げるフレーズ
# (notify.mjs の DEFAULT_PHRASES と一致させている)
PHRASE_DONE="${PHRASE_DONE:-作業が完了したわ。}"
PHRASE_ATTENTION="${PHRASE_ATTENTION:-確認が必要よ。}"
PHRASE_SUBAGENT="${PHRASE_SUBAGENT:-サブタスクが完了したわ。}"

# ---- 便利関数 ---------------------------------------------------------------

log() {
  printf '[generate-voices] %s\n' "$*"
}

die() {
  printf '[generate-voices] ERROR: %s\n' "$*" >&2
  exit 1
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "'$1' が見つかりません。インストールしてください。"
}

# URL エンコード (外部依存なし)
urlencode() {
  local LC_ALL=C
  local str="$1"
  local i c
  for (( i=0; i<${#str}; i++ )); do
    c="${str:i:1}"
    case "$c" in
      [a-zA-Z0-9._~-]) printf '%s' "$c" ;;
      *)               printf '%%%02X' "'$c" ;;
    esac
  done
}

# VOICEVOX 疎通確認
check_voicevox() {
  log "VOICEVOX エンジンに接続確認中: ${VOICEVOX_HOST}"
  if ! curl -fsS --connect-timeout 3 --max-time 3 "${VOICEVOX_HOST}/version" >/dev/null; then
    die "VOICEVOX エンジンに接続できません。起動していますか? (${VOICEVOX_HOST})"
  fi
  log "接続 OK"
}

# 最低限の RIFF/WAVE ヘッダーを確認する。エラー JSON/HTML を WAV として置かないため。
validate_wav() {
  local wav="$1"
  local size header riff_size

  [ -s "$wav" ] || die "WAV が空です (${wav})"
  size="$(wc -c < "$wav")"
  (( size > 44 )) || die "WAV が短すぎます (${wav})"
  header="$(od -An -tx1 -N12 "$wav" | tr -d '[:space:]')"
  case "$header" in
    52494646????????57415645) ;;
    *) die "WAV ヘッダーが不正です (${wav})" ;;
  esac
  # RIFF サイズはリトルエンディアン。レスポンスの途中切れを検出する。
  riff_size=$((16#${header:14:2}${header:12:2}${header:10:2}${header:8:2}))
  (( riff_size > 36 && riff_size + 8 <= size )) || die "WAV サイズが不正です (${wav})"
}

cleanup_temp_dir() {
  [ -z "${temp_dir:-}" ] || rm -rf "$temp_dir"
}

# 1 フレーズを WAV に変換して保存する
#   $1: 出力ファイルパス (例: /tmp/done.wav)
#   $2: 読み上げテキスト
synthesize() {
  local outfile="$1"
  local text="$2"
  local encoded
  encoded="$(urlencode "$text")"

  local query_json="${outfile}.json"

  log "生成中: ${outfile}  <- \"${text}\""

  # 1) audio_query: 音声合成用のクエリ (JSON) を取得
  curl -fsS --connect-timeout 3 --max-time 30 -X POST \
    "${VOICEVOX_HOST}/audio_query?text=${encoded}&speaker=${SPEAKER_ID}" \
    -H 'accept: application/json' \
    -o "$query_json" \
    || die "audio_query に失敗しました (${outfile})"

  # 2) synthesis: クエリから WAV を合成
  curl -fsS --connect-timeout 3 --max-time 30 -X POST \
    "${VOICEVOX_HOST}/synthesis?speaker=${SPEAKER_ID}" \
    -H 'accept: audio/wav' \
    -H 'Content-Type: application/json' \
    --data-binary "@${query_json}" \
    -o "$outfile" \
    || die "synthesis に失敗しました (${outfile})"

  validate_wav "$outfile"
}

# ---- メイン -----------------------------------------------------------------

main() {
  require_cmd curl
  mkdir -p "$ASSETS_DIR"

  # main の終了後も EXIT トラップから参照するためグローバルに保持する。
  temp_dir="$(mktemp -d "${ASSETS_DIR}/.generate-voices.XXXXXX")"
  trap cleanup_temp_dir EXIT
  trap 'exit 1' HUP INT TERM

  check_voicevox

  synthesize "${temp_dir}/done.wav"          "$PHRASE_DONE"
  synthesize "${temp_dir}/attention.wav"     "$PHRASE_ATTENTION"
  synthesize "${temp_dir}/subagent_done.wav" "$PHRASE_SUBAGENT"

  mv -f "${temp_dir}/done.wav" "${ASSETS_DIR}/done.wav"
  mv -f "${temp_dir}/attention.wav" "${ASSETS_DIR}/attention.wav"
  mv -f "${temp_dir}/subagent_done.wav" "${ASSETS_DIR}/subagent_done.wav"

  log "完了! -> ${ASSETS_DIR}"
  log "  done.wav          : ${PHRASE_DONE}"
  log "  attention.wav     : ${PHRASE_ATTENTION}"
  log "  subagent_done.wav : ${PHRASE_SUBAGENT}"
  log ""
  log "生成した音声の利用は VOICEVOX 利用規約と冥鳴ひまり利用規約に従ってください。"
  log "  - https://voicevox.hiroshiba.jp/term/"
  log "  - https://www.meimeihimari.com/terms-of-use"
}

main "$@"
