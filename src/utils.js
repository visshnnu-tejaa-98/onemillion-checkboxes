import { publisher, redis, subscriber } from "./redis-config.js";

export const MESSAGE = "message";
export const CONNECTION = "connection";
export const CHECKBOX_DB_KEY = "checkbox:db";
export const DB_DATA = "db:data";
export const USER_CLICK = "user:click";
export const INTERNAL_SERVER_CHECKBOX_CHANGE =
  "internal-server:checkbox:change";
export const CLICK_ERROR = "click:error";

export const RATE_LIMIT_TIME = 1 * 1000; // 1 Sec

export const userClickWithSocketIdKey = (socketId) => {
  return `user:click:${socketId}`;
};

export const getRateLimitKey = (socketId) => {
  return `rate-limiting:${socketId}`;
};

export const subscribeToChannel = async (key) => {
  await subscriber.subscribe(key);
};

export const publishToChannel = async (key, data) => {
  await publisher.publish(key, data);
};

export const syncRedisUpdatesToSockets = (io) => {
  subscriber.on(MESSAGE, (channel, message) => {
    try {
      const data = JSON.parse(message);
      io.emit(DB_DATA, data);
    } catch (error) {
      console.error("Failed to parse incoming Redis message:", error);
    }
  });
};

export const sendInitialCheckboxState = async (socket, redisClient) => {
  const rawData = await redisClient.get(CHECKBOX_DB_KEY);
  if (rawData) {
    socket.emit(DB_DATA, JSON.parse(rawData));
  } else {
    socket.emit(DB_DATA, []);
  }
};

export const isRateLimited = async (socketId, redisClient) => {
  const rateLimitKey = getRateLimitKey(socketId);
  const rateLimitExists = await redisClient.exists(rateLimitKey);

  if (rateLimitExists) {
    const lastOperationTime = await redisClient.get(getRateLimitKey(socketId));

    if (lastOperationTime) {
      const timeElapsed = Date.now() - lastOperationTime;
      if (timeElapsed < RATE_LIMIT_TIME) {
        return true;
      }
    }
  }
  await redis.set(getRateLimitKey(socketId), Date.now());
  return false;
};

export const toggleCheckboxState = (rawData, dataId) => {
  const remoteData = rawData ? JSON.parse(rawData) : [];
  let index = remoteData.indexOf(dataId);

  if (!remoteData.includes(dataId)) {
    remoteData.push(dataId);
  } else {
    remoteData.splice(index, 1);
  }
  return remoteData;
};
