import { route, ROUTE_CONFIG } from "../../../../src/vercel-route.js";
export const config = ROUTE_CONFIG;
export default route((u) => `/v1/secrets/handoff/${u.pathname.split("/").pop()}`);
