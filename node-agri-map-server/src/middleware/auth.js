const jwt = require('jsonwebtoken');
const ApiError = require('../utils/ApiError');

const authMiddleware = (req, res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return next(new ApiError(401, 'No token provided'));
  }
  const token = header.slice(7).trim();
  if (!token) return next(new ApiError(401, 'No token provided'));

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || process.env.SECRET_KEY || '', {
      algorithms: ['HS256']
    });
    if (!decoded.user_id || !decoded.email) {
      return next(new ApiError(401, 'Token missing required claims'));
    }
    req.user = {
      id: decoded.user_id,
      email: decoded.email,
      role: decoded.role || 'farmer',
      cooperative_ids: decoded.cooperative_ids || []
    };
    req.userId = req.user.id;
    req.userRole = req.user.role;
    next();
  } catch (error) {
    next(new ApiError(401, 'Invalid or expired token'));
  }
};

const authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return next(new ApiError(403, 'Insufficient permissions'));
  }
  next();
};

module.exports = { authMiddleware, authorize };
