# Technical debt

| Severity | Item |
|---|---|
| MEDIUM | Lists load all rows, then filter and page in memory. Measured with 50,000 stock moves: about 0.1 to 0.2 s per page. It grows with data; move paging into SQL. |
| MEDIUM | The interface is one large HTML file with inline script; hard to maintain. |
| MEDIUM | No automated browser tests in the package; screen checks were run once during the build. |
| MEDIUM | Server error messages and insight texts are English only. |
| LOW | Role permissions are shown as raw codes. |
| LOW | The notification count recalculates insights on every page change. |
