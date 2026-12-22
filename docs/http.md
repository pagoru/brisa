# HTTP requests

`.http` and `.rest` files hold requests, written as for JetBrains' HTTP Client or VS Code's REST Client. The app sends them itself, so CORS does not apply. The [HTTP Requests card](http-requests.md) edits and sends them from a form.

```http
@api = {{host}}/v1

### Sign in
# @name login
POST {{api}}/login
Content-Type: application/json

{ "user": "ann", "password": "{{password}}" }

### Who am I
GET {{api}}/me
Authorization: Bearer {{login.response.body.$.token}}
```

## Writing requests

- `###` separates requests. The method may be left out (GET). Indented `?` and `&` lines continue the address.
- `# @name` names a request. `# @no-redirect` keeps a redirect as the answer. `# @no-log` keeps the response out of the history.
- `< ./file` sends a file as (part of) the body; `<@ ./file` also fills its variables.
- `Authorization: Basic user password` is encoded for you.

## Variables

- `@name = value` in the file, or values from environment files, which the file wins over.
- `http-client.env.json` and `http-client.private.env.json`, in the file's folder or any folder above it up to the project. Add the private one to `.gitignore`. [Edit both as a table](http-requests.md#environments).
- Pick the environment above the file. Values in `$shared` apply to all.
- `{{$uuid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, `{{$random.integer(1, 9)}}`.
- `{{name.response.body.$.path}}` and `{{name.response.headers.X-Id}}` read the last response of a named request.

```json
{ "dev": { "host": "http://localhost:8000" } }
```

## Running

Click the green arrow beside a request, press ⌘⏎ anywhere in it, or right-click it and choose Run Request. Copy as cURL is in the same menu.

## Responses

The HTTP card opens beside the file with status, time and size.

- **Body** by content type: indented, foldable JSON; HTML, XML and text with colors; images. Other data can be saved to a file.
- **Headers**, **Raw**, and **Request** as it was sent.
- **History**: the last 100 responses (100 MB at most). Click one to open it, Run Again sends it as it was.

The history is in `<project>/.brisa/http/`, which git ignores. It holds what was sent, tokens included; Clear deletes it.

## Limits

- Response handler and pre-request scripts (`> {% %}`) are skipped, not run.
- No cookie jar, GraphQL or WebSocket requests.
- 20 MB of a body are read, 2 MB shown; a request times out after 2 minutes.

Code: `app/client/http/` and `app/core/src/http.rs`.
