import { route, ROUTE_CONFIG } from "../../../../src/vercel-route.js";
export const config = ROUTE_CONFIG;
export default route((u) => `/v1/conversations/${u.pathname.split("/")[3]}/messages`);
