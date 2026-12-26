# Domains and HTTPS

ShipYard can assign each application a subdomain and configure Nginx and HTTPS. You can also connect a custom domain through Cloudflare.

## Set up DNS

For a dashboard at `deploy.example.com`, create these records in the `example.com` zone. Replace the example target with your server's public IPv4 address.

| Type | Name   | Target       |
| ---- | ------ | ------------ |
| A    | deploy | 203.0.113.10 |
| A    | *      | 203.0.113.10 |

The wildcard covers app names such as `store.example.com`. Alternatively, configure Cloudflare in Settings to create individual records. Check existing A, AAAA and CNAME records before moving a hostname.

## Connect a custom domain

Configure a Cloudflare token with DNS edit access for the intended zone and set the zone ID in Settings. Open the project's domain settings, enter the hostname and review the DNS and Nginx checks. Enable the optional www redirect if you want both names to reach the same site.

A switch can reactivate the current build. Review pre-deploy commands and resolve conflicts with existing sites before proceeding.

## Verify HTTPS

Check the domain status for DNS and certificate issuance. Test the public URL from outside the server.

```sh
curl -sS -o /dev/null -w '%{http_code}\n' https://store.example.com/
```

If TLS fails, check that DNS points at the intended server, ports 80 and 443 are reachable and the certificate covers each hostname. If the certificate is valid but the page is wrong, check the project's live build and domain assignment in [deployment history](deployments.md).
