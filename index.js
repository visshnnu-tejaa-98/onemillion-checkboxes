import "dotenv/config";
import { createServer } from "node:http";
import path from "node:path";
import express from "express";
import { Server } from "socket.io";
import { publisher, subscriber, redis } from "./src/redis-config.js";
import {
  CHECKBOX_DB_KEY,
  CLICK_ERROR,
  CONNECTION,
  DB_DATA,
  INTERNAL_SERVER_CHECKBOX_CHANGE,
  MESSAGE,
  publishToChannel,
  RATE_LIMIT_TIME,
  getRateLimitKey,
  subscribeToChannel,
  USER_CLICK,
  userClickWithSocketIdKey,
  syncRedisUpdatesToSockets,
  sendInitialCheckboxState,
  isRateLimited,
  toggleCheckboxState,
} from "./src/utils.js";

async function main() {
  const app = express();
  app.use(express.static(path.resolve("./public")));
  const PORT = process.env.PORT || 9000;

  const server = createServer(app);

  const io = new Server();
  io.attach(server);

  await subscribeToChannel(INTERNAL_SERVER_CHECKBOX_CHANGE);

  syncRedisUpdatesToSockets(io);

  io.on(CONNECTION, async (socket) => {
    sendInitialCheckboxState(socket, redis);

    socket.on(USER_CLICK, async (data) => {
      const rateLimited = await isRateLimited(socket.id, redis);

      if (rateLimited) {
        socket.emit(CLICK_ERROR, { error: "Please wait!" });
        return;
      }

      const rawData = await redis.get(CHECKBOX_DB_KEY);
      const updatedData = toggleCheckboxState(rawData, data.id);
      const updatedDataString = JSON.stringify(updatedData);
      await redis.set(CHECKBOX_DB_KEY, updatedDataString);

      await publishToChannel(
        INTERNAL_SERVER_CHECKBOX_CHANGE,
        updatedDataString,
      );
    });
  });

  server.listen(PORT, () =>
    console.log(
      `🚀 Server is up and running at port https://localhost:${PORT}`,
    ),
  );
}

main();
