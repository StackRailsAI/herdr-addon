"""StackRails policies and findings for the Herdr StackRails mod.

Talks to the StackRails MCP server with the sign-in Claude Code saved for it, which it reads and
never copies, stores or refreshes. Prints one JSON object to stdout:
{org, server, environment, policies, findings, findings_total, fetched_at} or {error, hint}.

Server choice: $STACKRAILS_MCP_URL, else "server" in config.json beside this file, else the
StackRails server Claude is signed in to (production first).
"""
import json, os, sys, time, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CREDENTIALS = os.path.join(os.path.expanduser("~"), ".claude", ".credentials.json")
PRODUCTION = "https://mcp.stackrails.ai"


def configured_server():
    env = os.environ.get("STACKRAILS_MCP_URL")
    if env:
        return env.rstrip("/")
    try:
        with open(os.path.join(HERE, "config.json"), encoding="utf-8") as fh:
            server = (json.load(fh).get("server") or "").strip()
        return server.rstrip("/") or None
    except (OSError, ValueError):
        return None


def sign_ins():
    """Claude's saved StackRails sign-ins: [(server, token, expires_at_seconds)]."""
    try:
        with open(CREDENTIALS, encoding="utf-8") as fh:
            entries = (json.load(fh).get("mcpOAuth") or {}).values()
    except (OSError, ValueError):
        return []
    out = []
    for e in entries:
        url = (e.get("serverUrl") or "").rstrip("/")
        if e.get("accessToken") and url.startswith("https://") and url.split("/")[2].endswith("stackrails.ai"):
            exp = e.get("expiresAt") or 0
            out.append((url, e["accessToken"], exp / 1000 if exp > 1e11 else exp))
    return out


def pick(server):
    found = sign_ins()
    if server:
        found = [s for s in found if s[0] == server]
    if not found:
        return None
    now = time.time()
    # Valid before expired, production before other environments, then the longest-lived.
    return sorted(found, key=lambda s: (not (s[2] == 0 or s[2] > now), s[0] != PRODUCTION, -s[2]))[0]


class Mcp:
    def __init__(self, server, token):
        self.server, self.token, self.session, self.n = server, token, None, 0

    def post(self, body, expect_reply=True):
        headers = {"Authorization": f"Bearer {self.token}", "Content-Type": "application/json",
                   "Accept": "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18"}
        if self.session:
            headers["Mcp-Session-Id"] = self.session
        req = urllib.request.Request(self.server, data=json.dumps(body).encode(), method="POST", headers=headers)
        with urllib.request.urlopen(req, timeout=90) as r:
            self.session = r.headers.get("Mcp-Session-Id") or self.session
            raw = r.read().decode("utf-8", "replace")
        if not expect_reply:
            return None
        if raw.lstrip().startswith("{"):
            return json.loads(raw)
        for line in raw.splitlines():
            if line.startswith("data:"):
                msg = json.loads(line[5:].strip())
                if msg.get("id") == body.get("id"):
                    return msg
        raise RuntimeError("The server sent no reply")

    def call(self, method, params):
        self.n += 1
        msg = self.post({"jsonrpc": "2.0", "id": self.n, "method": method, "params": params})
        if msg.get("error"):
            raise RuntimeError(msg["error"].get("message", "error"))
        return msg["result"]

    def tool(self, name, args):
        res = self.call("tools/call", {"name": name, "arguments": args})
        text = "".join(c.get("text", "") for c in res.get("content", []) if c.get("type") == "text")
        data = json.loads(text) if text.strip().startswith("{") else {"text": text}
        if res.get("isError") or data.get("ok") is False:
            raise RuntimeError(data.get("message") or data.get("error") or text[:200])
        return data


def load():
    server = configured_server()
    chosen = pick(server)
    if not chosen:
        where = server or "StackRails"
        return {"error": f"Claude is not signed in to {where}",
                "hint": "In Claude Code run /mcp, choose the stackrails server and sign in. This panel uses that sign-in."}
    server, token, exp = chosen
    if exp and exp < time.time():
        return {"error": "The StackRails sign-in has expired",
                "hint": "Ask any Claude Code session a StackRails question; it renews the sign-in, then press ↻."}
    m = Mcp(server, token)
    m.call("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                          "clientInfo": {"name": "herdr-stackrails-mod", "version": "1.0.0"}})
    m.post({"jsonrpc": "2.0", "method": "notifications/initialized"}, expect_reply=False)

    policies, offset = [], 0
    while offset is not None and len(policies) < 1000:
        page = m.tool("rules", {"action": "list", "limit": 200, "offset": offset, "intent": "Herdr StackRails panel"})
        policies += page.get("results", [])
        offset = page.get("next_offset")
    found = m.tool("rules", {"action": "violations", "limit": 1000, "orderBy": "severity", "includeTotal": True,
                             "intent": "Herdr StackRails panel"})

    keep = ("id", "policy", "severity", "evidence", "detectedAt", "status", "resource", "resourceType", "component",
            "owners", "file", "lineStart", "policyEntityId", "portal_url", "causedByFiles")
    descriptions, findings = {}, []
    for f in found.get("results", []):
        descriptions.setdefault(f.get("policyEntityId"), f.get("description"))
        row = {k: f.get(k) for k in keep}
        row["causedByFiles"] = (row.get("causedByFiles") or [])[:5]
        findings.append(row)
    for p in policies:
        p["description"] = descriptions.get(p.get("entity_id"))

    host = server.split("/")[2]
    return {"org": policies[0]["entity_id"].split(":")[1] if policies else None,
            "server": server, "environment": "production" if server == PRODUCTION else host.split(".")[1] if host.count(".") > 2 else host,
            "fetched_at": int(time.time() * 1000), "expires_at": int(exp * 1000) if exp else None,
            "policies": policies, "findings": findings, "findings_total": found.get("total")}


if __name__ == "__main__":
    try:
        out = load()
    except urllib.error.HTTPError as e:
        out = {"error": f"StackRails answered {e.code}",
               "hint": "Sign in again: run /mcp in Claude Code." if e.code in (401, 403) else str(e.reason)}
    except Exception as e:  # The panel shows any failure as text instead of crashing.
        out = {"error": "Could not reach StackRails", "hint": str(e)[:300]}
    sys.stdout.write(json.dumps(out))
