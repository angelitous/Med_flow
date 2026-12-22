# MEDFLOW institutional reverse proxy (reference)

This is an example profile for a hospital-managed Nginx edge. It is not enabled automatically and does not replace the institution's network, certificate, firewall, WAF or security review.

1. Merge the contents of `medflow-http-context.conf.example` into the `http {}` context of the institution's `nginx.conf`. Do not include it from inside a server block.
2. Copy `medflow-server.conf.example` into the institution's `conf.d` directory. Replace the example hostname and certificate/key paths. Confirm that the certificate SAN covers the public MEDFLOW hostname and that the private key is readable only by the Nginx service.
3. Restrict port 4173 to loopback on the MEDFLOW host; the application Compose mapping already binds to 127.0.0.1.
4. Validate the rendered configuration with `nginx -t`, reload Nginx and verify HTTPS/TLS from a separate authorized host.
5. Confirm HSTS is appropriate for the hospital's domain and rollout strategy before enforcing it broadly.

Security properties in this reference:
- TLS 1.2 and TLS 1.3 only; no TLS early data or TLS session tickets.
- HSTS is emitted at the TLS terminator; Node does not pretend to terminate TLS.
- Core requests are bounded by per-IP request and connection limits (8 requests/sec average, burst 20; max 20 concurrent connections). SCIM connector routes use a separate 2 requests/sec average, burst 10; max 10 concurrent connections.
- Access logs use `$uri`, not `$request` or `$request_uri`, so OAuth query parameters are not recorded.
- Only `/core/` is proxied; the health route is local-only and other paths return 404.
- Request body size and connection timeouts are bounded.

The limits are a conservative starting point, not calibrated to a measured hospital workload. Adjust them only after load testing and security review. If Nginx is behind another load balancer, configure trusted real-client-IP ranges explicitly; never trust arbitrary `X-Forwarded-For` values from the internet. Do not publish the app port directly.
