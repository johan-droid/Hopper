#!/usr/bin/env bash
set -euo pipefail

# Required:
#   API_BASE="https://api.your-hopper-domain.com"   (or same as WEB_BASE for same-origin)
#   WEB_BASE="https://your-hopper-domain.com"       (no trailing slash; used as Origin header)
# Optional:
#   METRICS_TOKEN="..."        # Or falls back to CRON_SECRET if set
#   CRON_SECRET="..."
#   VERCEL_CURL=1              # Use authenticated Vercel CLI when deployment protection is enabled
#   RUN_SIDE_EFFECT_CRONS=1    # Opt-in ONLY: runs queue-drain & alert-dispatch (has real side effects!)
#   SESSION_COOKIE="hopper_session=..."  # Throwaway test login cookie for Phase C

API_BASE="${API_BASE:?Set API_BASE (e.g. https://hopper.dev)}"
WEB_BASE="${WEB_BASE:-$API_BASE}"
API_BASE="${API_BASE%/}"
WEB_BASE="${WEB_BASE%/}"

HEALTH_PATH="${HEALTH_PATH:-/api/health}"
WEBHOOK_PATH="${WEBHOOK_PATH:-/api/webhooks/github}"
SESSION_PATH="${SESSION_PATH:-/api/auth/session}"
LOGOUT_PATH="${LOGOUT_PATH:-/api/auth/logout}"
PROTECTED_CHECK_PATH="${PROTECTED_CHECK_PATH:-/api/workspaces}"

command -v curl >/dev/null || { echo "Missing curl"; exit 1; }
command -v jq   >/dev/null || { echo "Missing jq"; exit 1; }
if [[ "${VERCEL_CURL:-0}" == "1" ]]; then
  command -v vercel >/dev/null || { echo "Missing Vercel CLI (required when VERCEL_CURL=1)"; exit 1; }
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

PASS=0
FAIL=0

assert_status() {
  local name="$1" expected_regex="$2" actual="$3" body_file="$4"
  if [[ "$actual" =~ ^($expected_regex)$ ]]; then
    echo "PASS [$actual] $name"
    PASS=$((PASS + 1))
  else
    echo "FAIL [$actual != $expected_regex] $name"
    echo "  Body: $(head -c 300 "$body_file")"
    FAIL=$((FAIL + 1))
  fi
}

req() {
  local timeout="$1" out="$2"; shift 2
  if [[ "${VERCEL_CURL:-0}" == "1" ]]; then
    local request_url="" argument
    local -a curl_args=()
    for argument in "$@"; do
      if [[ "$argument" =~ ^https?:// ]]; then
        if [[ -n "$request_url" ]]; then
          echo "Multiple request URLs passed to Vercel CLI mode" >&2
          return 1
        fi
        request_url="$argument"
      else
        curl_args+=("$argument")
      fi
    done
    if [[ -z "$request_url" ]]; then
      echo "No request URL passed to Vercel CLI mode" >&2
      return 1
    fi
    if [[ "$request_url" =~ ^(https?://[^/]+)(/.*)?$ ]]; then
      local deployment_url="${BASH_REMATCH[1]}"
      local request_path="${BASH_REMATCH[2]:-/}"
    else
      echo "Invalid request URL for Vercel CLI: $request_url" >&2
      return 1
    fi

    local metadata_file="${out}.meta"
    vercel curl --deployment "$deployment_url" "$request_path" -- \
      --max-time "$timeout" -sS -o "$out" -w 'HOPPER_HTTP_STATUS:%{http_code}\n' "${curl_args[@]}" >"$metadata_file"
    local status
    status="$(sed -n 's/^HOPPER_HTTP_STATUS://p' "$metadata_file" | tail -n 1)"
    if [[ -z "$status" ]]; then
      echo "Vercel CLI did not report an HTTP status: $(head -c 200 "$metadata_file")" >&2
      return 1
    fi
    printf '%s' "$status"
    return 0
  fi

  curl -sS --max-time "$timeout" -o "$out" -w "%{http_code}" "$@"
}

echo "=== Phase A: Public Health & Fail-Closed Security Boundary ==="

code=$(req 20 "$TMP_DIR/web.out" "$WEB_BASE/")
assert_status "Frontend root loads" "200|307|308" "$code" "$TMP_DIR/web.out"

code=$(req 20 "$TMP_DIR/health.out" "$API_BASE$HEALTH_PATH")
assert_status "Backend /api/health returns 200" "200" "$code" "$TMP_DIR/health.out"
if jq -e '.status == "healthy"' "$TMP_DIR/health.out" >/dev/null 2>&1; then
  echo "PASS [JSON] /api/health reports status == healthy"
  PASS=$((PASS + 1))
else
  echo "FAIL [JSON] /api/health is degraded or malformed: $(head -c 300 "$TMP_DIR/health.out")"
  FAIL=$((FAIL + 1))
fi

code=$(req 20 "$TMP_DIR/devlogin.out" -X POST "$API_BASE/api/auth/dev-login" \
  -H "Content-Type: application/json" -d '{}')
assert_status "dev-login blocked in production" "403|404" "$code" "$TMP_DIR/devlogin.out"

code=$(req 20 "$TMP_DIR/patlogin.out" -X POST "$API_BASE/api/auth/github/token" \
  -H "Content-Type: application/json" -d '{"token":"ghp_invalid"}')
assert_status "Public PAT token login blocked" "403" "$code" "$TMP_DIR/patlogin.out"

if jq -e '.success == false and (.error.code | type == "string") and (.error.message | type == "string") and (has("requestId"))' "$TMP_DIR/patlogin.out" >/dev/null 2>&1; then
  echo "PASS [JSON] Unified error envelope verified (code + message + requestId)"
  PASS=$((PASS + 1))
else
  echo "FAIL [JSON] Error envelope mismatch: $(head -c 300 "$TMP_DIR/patlogin.out")"
  FAIL=$((FAIL + 1))
fi

code=$(req 20 "$TMP_DIR/metrics_unauth.out" "$API_BASE/api/metrics")
assert_status "Unauthenticated /api/metrics rejected" "401|403" "$code" "$TMP_DIR/metrics_unauth.out"

code=$(req 20 "$TMP_DIR/cron_unauth.out" -X POST "$API_BASE/api/cron/queue-drain")
assert_status "Unauthenticated /api/cron/queue-drain rejected" "401|403" "$code" "$TMP_DIR/cron_unauth.out"

code=$(req 20 "$TMP_DIR/webhook_bad.out" -X POST "$API_BASE$WEBHOOK_PATH" \
  -H "Content-Type: application/json" \
  -H "X-GitHub-Event: workflow_run" \
  -H "X-GitHub-Delivery: 00000000-0000-4000-8000-000000000001" \
  -H "X-Hub-Signature-256: sha256=0000000000000000000000000000000000000000000000000000000000000000" \
  -d '{"action":"completed"}')
assert_status "Webhook rejects forged HMAC signature" "401" "$code" "$TMP_DIR/webhook_bad.out"

code=$(req 15 "$TMP_DIR/cors.out" -I -X OPTIONS "$API_BASE$HEALTH_PATH" \
  -H "Origin: https://evil.example.com" \
  -H "Access-Control-Request-Method: POST")
cors_hdr=$(tr -d '\r' < "$TMP_DIR/cors.out" | grep -i '^access-control-allow-origin:' || true)
if [[ -z "$cors_hdr" || ( "$cors_hdr" != *"evil.example.com"* && "$cors_hdr" != *"*"* ) ]]; then
  echo "PASS [CORS] Untrusted origin not reflected"
  PASS=$((PASS + 1))
else
  echo "FAIL [CORS] Unexpected header: $cors_hdr"
  FAIL=$((FAIL + 1))
fi

echo ""
echo "=== Phase B: Read-Only Metrics & Opt-In Cron Checks ==="

METRICS_BEARER="${METRICS_TOKEN:-${CRON_SECRET:-}}"
if [[ -n "$METRICS_BEARER" ]]; then
  code=$(req 20 "$TMP_DIR/metrics_auth.out" "$API_BASE/api/metrics" \
    -H "Authorization: Bearer $METRICS_BEARER")
  assert_status "Authenticated /api/metrics succeeds (read-only)" "200" "$code" "$TMP_DIR/metrics_auth.out"
else
  echo "SKIP /api/metrics auth check (set METRICS_TOKEN or CRON_SECRET)"
fi

if [[ "${RUN_SIDE_EFFECT_CRONS:-0}" == "1" && -n "${CRON_SECRET:-}" ]]; then
  echo "WARN Running live cron endpoints (may process queued jobs / send real alerts)..."
  code=$(req 45 "$TMP_DIR/cron_drain.out" -X POST "$API_BASE/api/cron/queue-drain" \
    -H "Authorization: Bearer $CRON_SECRET")
  assert_status "Authenticated /api/cron/queue-drain succeeds" "200" "$code" "$TMP_DIR/cron_drain.out"

  code=$(req 30 "$TMP_DIR/cron_alert.out" -X POST "$API_BASE/api/cron/alert-dispatch" \
    -H "Authorization: Bearer $CRON_SECRET")
  assert_status "Authenticated /api/cron/alert-dispatch succeeds" "200" "$code" "$TMP_DIR/cron_alert.out"
else
  echo "SKIP live cron execution (set RUN_SIDE_EFFECT_CRONS=1 and CRON_SECRET to explicitly trigger)"
fi

echo ""
echo "=== Phase C: Authenticated Diagnosis, Origin Guard & Logout Revocation ==="

if [[ -n "${SESSION_COOKIE:-}" ]]; then
  # 1. Malformed UUID returns 400
  code=$(req 20 "$TMP_DIR/bad_uuid.out" "$API_BASE/api/failures/not-a-valid-uuid" \
    -H "Cookie: $SESSION_COOKIE")
  assert_status "Malformed failure UUID returns 400" "400" "$code" "$TMP_DIR/bad_uuid.out"

  # 2. Cookie mutation WITHOUT Origin header must be blocked (CSRF guard)
  code=$(req 20 "$TMP_DIR/csrf_block.out" -X POST "$API_BASE/api/diagnose/adhoc" \
    -H "Cookie: $SESSION_COOKIE" \
    -H "Content-Type: application/json" \
    -d '{"rawLog":"Error: test"}')
  assert_status "Cookie POST without Origin rejected (CSRF guard)" "403" "$code" "$TMP_DIR/csrf_block.out"

  # 3. Ad-hoc diagnosis WITH Origin header & 75s timeout (> 60s AI_OVERALL_DEADLINE_MS)
  code=$(req 75 "$TMP_DIR/diagnose.out" -X POST "$API_BASE/api/diagnose/adhoc" \
    -H "Origin: $WEB_BASE" \
    -H "Cookie: $SESSION_COOKIE" \
    -H "Content-Type: application/json" \
    -d '{"rawLog":"Run npm test\nAuthorization: Bearer ghp_1234567890abcdef1234567890abcdef1234\nError: Cannot find module '\''./missing-config'\''\nProcess completed with exit code 1."}')
  assert_status "POST /api/diagnose/adhoc succeeds with Origin" "200" "$code" "$TMP_DIR/diagnose.out"

  if jq -e '(.rootCause | type == "string") and (.suggestedFix | type == "string") and (.source | IN("ai","fallback","cache")) and (.evidence | type == "array") and (has("requestId"))' "$TMP_DIR/diagnose.out" >/dev/null 2>&1; then
    echo "PASS [JSON] Ad-hoc diagnosis contract verified (source=$(jq -r '.source' "$TMP_DIR/diagnose.out"))"
    PASS=$((PASS + 1))
  else
    echo "FAIL [JSON] Ad-hoc diagnosis missing expected contract fields: $(head -c 300 "$TMP_DIR/diagnose.out")"
    FAIL=$((FAIL + 1))
  fi

  if grep -q "ghp_1234567890abcdef" "$TMP_DIR/diagnose.out"; then
    echo "FAIL [SCRUB] Secret token leaked in diagnosis response!"
    FAIL=$((FAIL + 1))
  else
    echo "PASS [SCRUB] Secret token redacted before response"
    PASS=$((PASS + 1))
  fi

  # 4. Logout WITH Origin header confirms durable revocation
  code=$(req 20 "$TMP_DIR/logout.out" -X POST "$API_BASE$LOGOUT_PATH" \
    -H "Origin: $WEB_BASE" \
    -H "Cookie: $SESSION_COOKIE")
  assert_status "POST $LOGOUT_PATH confirms revocation" "200" "$code" "$TMP_DIR/logout.out"

  # 5. Replaying revoked cookie: /api/auth/session returns 200 with authenticated == false
  code=$(req 20 "$TMP_DIR/replay_session.out" "$API_BASE$SESSION_PATH" \
    -H "Cookie: $SESSION_COOKIE")
  assert_status "Revoked cookie on $SESSION_PATH returns 200" "200" "$code" "$TMP_DIR/replay_session.out"
  if jq -e '.authenticated == false' "$TMP_DIR/replay_session.out" >/dev/null 2>&1; then
    echo "PASS [JSON] Revoked cookie reports authenticated == false"
    PASS=$((PASS + 1))
  else
    echo "FAIL [JSON] Revoked cookie still authenticated: $(head -c 300 "$TMP_DIR/replay_session.out")"
    FAIL=$((FAIL + 1))
  fi

  # 6. Replaying revoked cookie against a protected route must return 401
  code=$(req 20 "$TMP_DIR/replay_protected.out" "$API_BASE$PROTECTED_CHECK_PATH" \
    -H "Cookie: $SESSION_COOKIE")
  assert_status "Revoked cookie rejected on $PROTECTED_CHECK_PATH" "401" "$code" "$TMP_DIR/replay_protected.out"
else
  echo "SKIP Phase C (set SESSION_COOKIE='hopper_session=...' from a throwaway login to test)"
fi

echo ""
echo "========================================"
echo "Smoke Test Summary: $PASS passed, $FAIL failed"
echo "========================================"
[[ "$FAIL" -eq 0 ]]
