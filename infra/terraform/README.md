# Infrastructure — Terraform

Manages the Cloudflare DNS records for **my-hub**. The app runs on a home server and is reached only
through a Cloudflare Tunnel (no open ports); the tunnel itself is managed with `cloudflared` on that server.

## Resources

| Resource                | Details                                                                           |
| ----------------------- | --------------------------------------------------------------------------------- |
| `cloudflare_record` × 2 | Proxied CNAMEs `hub.alexiuc.dev` and `mcp.alexiuc.dev` → the tunnel (`tunnel_id`) |

## Prerequisites

- [Terraform](https://developer.hashicorp.com/terraform/install) ≥ 1.6
- A [Cloudflare API token](https://dash.cloudflare.com/profile/api-tokens) with `Zone → DNS → Edit` for `alexiuc.dev`

## Usage

```bash
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars  # fill in the token and zone ID
terraform init
terraform plan
terraform apply
```

## What's gitignored

| File/Dir            | Reason                                                  |
| ------------------- | ------------------------------------------------------- |
| `terraform.tfvars`  | Contains the API token                                  |
| `terraform.tfstate` | Contains resource IDs — store locally, back up manually |
| `.terraform/`       | Provider binaries — auto-downloaded by `terraform init` |
