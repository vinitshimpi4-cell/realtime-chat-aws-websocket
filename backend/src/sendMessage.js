import { realHandlers } from "./chat.js";
export const handler = async (event) => (await realHandlers(event)).onSendMessage(event);
