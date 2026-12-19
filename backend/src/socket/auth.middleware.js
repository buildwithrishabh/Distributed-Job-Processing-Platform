const jwt = require("jsonwebtoken");
const { ACCESS_TOKEN_SECRET, JWT_SECRET } = require("../config/env");
const User = require("../models/user");

const socketAuthMiddleware = async (socket, next) => {
  try {
    let token = null;

    // Prioritize explicit handshake auth token (matches REST Authorization: Bearer),
    // then fall back to HttpOnly accessToken cookie.
    const authToken = socket.handshake.auth?.token;
    if (typeof authToken === "string" && authToken.trim()) {
      token = authToken.trim();
    } else if (socket.handshake.headers.authorization?.startsWith("Bearer ")) {
      token = socket.handshake.headers.authorization.split(" ")[1];
    } else {
      const cookieHeader = socket.handshake.headers.cookie;

      if (!cookieHeader) {
        return next(new Error("Authentication required"));
      }

      const cookies = Object.fromEntries(
        cookieHeader.split(";").map((cookie) => {
          const [key, ...value] = cookie.trim().split("=");
          return [key, decodeURIComponent(value.join("="))];
        }),
      );

      token = cookies.accessToken;

      if (!token) {
        return next(new Error("Access token missing"));
      }
    }

    const secret = process.env.JWT_ACCESS_SECRET || ACCESS_TOKEN_SECRET || JWT_SECRET;
    const decoded = jwt.verify(token, secret);

    const user = await User.findById(decoded.id).select("_id email name");

    if (!user) {
      return next(new Error("User not found"));
    }

    socket.user = user;

    next();
  } catch (error) {
    return next(new Error("Unauthorized"));
  }
};

module.exports = socketAuthMiddleware;
