# ── hub.alexiuc.dev / mcp.alexiuc.dev ────────────────────────────────────────
# Served from the home server through Cloudflare Tunnel "nuc8": proxied CNAMEs to the tunnel,
# TLS terminates at Cloudflare. The tunnel itself is managed with cloudflared on the server.

resource "cloudflare_record" "hub" {
  zone_id = var.cloudflare_zone_id
  name    = "hub"
  type    = "CNAME"
  content = "${var.tunnel_id}.cfargotunnel.com"
  proxied = true
  ttl     = 1
  comment = "my-hub Next.js admin panel (Cloudflare Tunnel)"
}

resource "cloudflare_record" "mcp" {
  zone_id = var.cloudflare_zone_id
  name    = "mcp"
  type    = "CNAME"
  content = "${var.tunnel_id}.cfargotunnel.com"
  proxied = true
  ttl     = 1
  comment = "my-hub Fastify MCP server (Cloudflare Tunnel)"
}
