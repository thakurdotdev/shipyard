# Deploy a Go app

ShipYard runs a compiled Go executable. Choose the directory containing your Go module and build the server for the deployment machine.

## Select the main package

If the main package is at the module root, use this build command.

```sh
go build -o app .
```

If the repository has several commands, choose the server explicitly. For example, a server in `cmd/api` uses `go build -o app ./cmd/api`. Keep migration commands separate from the long-running server.

## Bind the assigned port

A minimal HTTP server can use the port supplied by ShipYard and bind to loopback behind Nginx.

```go
package main

import (
    "log"
    "net"
    "net/http"
    "os"
)

func main() {
    http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
        w.Write([]byte("Ready"))
    })
    log.Fatal(http.ListenAndServe(net.JoinHostPort("127.0.0.1", os.Getenv("PORT")), nil))
}
```

## Check startup

Select **Go**, deploy and check the public URL. If activation fails, confirm that the selected build command produced an executable named `app` in the project folder. Check the runtime log for missing environment variables or port errors. See [deployment troubleshooting](../deployments.md).
