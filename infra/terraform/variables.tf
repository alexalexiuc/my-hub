variable "cloudflare_api_token" {
  description = "Cloudflare API token with Zone:DNS:Edit permission scoped to alexiuc.dev. Generate at dash.cloudflare.com → My Profile → API Tokens."
  type        = string
  sensitive   = true
}

variable "cloudflare_zone_id" {
  description = "Cloudflare Zone ID for alexiuc.dev. Found at dash.cloudflare.com → alexiuc.dev → Overview → right sidebar."
  type        = string
}

variable "tunnel_id" {
  description = "Cloudflare Tunnel ID that hub and mcp route to (cloudflared tunnel list)"
  type        = string
  default     = "a1c66a3b-575c-4419-bddb-418a382c2cd5"
}
