# Install ShipYard

Start with a Debian or Ubuntu server, a user with sudo access and a GitHub account. For public HTTPS deployments, choose a domain you control.

## Prepare the server

Point a dashboard hostname such as `deploy.example.com` at your server. Add a wildcard DNS record for apps or configure Cloudflare after setup. Allow public web traffic on ports 80 and 443. See [Domains and HTTPS](domains.md) for a DNS example.

The installer configures Nginx, PostgreSQL, Redis, Bun and pm0. Check for existing sites and services on a shared machine before running it.

## Run the installer

Download the installer on your server, inspect it and run it from the same directory.

```sh
curl -fsSL https://shipyard.thakur.dev/install.sh -o shipyard-install.sh
less shipyard-install.sh
bash shipyard-install.sh
```

Enter the dashboard hostname when prompted. Open the private setup link printed by the installer, create the GitHub App and sign in. The first account becomes the owner. Keep sign-ups closed unless you trust additional users to deploy code.

## Verify the installation

Run the read-only diagnostic and check that the dashboard opens over HTTPS.

```sh
/opt/shipyard/scripts/install.sh doctor
```

Grant the GitHub App access to a test repository and [deploy your first build](deployments.md). Review [app isolation](security.md) before hosting other people's code.

## Update later

Back up your database and keep a secure copy of `/opt/shipyard/.env`. The existing secret is needed to decrypt saved values. Run the updater to rebuild changed components, apply migrations and restart services.

```sh
/opt/shipyard/scripts/install.sh update
```
