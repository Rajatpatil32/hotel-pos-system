const errorHandler = (err, req, res, next) => {
  console.error("API Error:", err.message);

  const status = err.status || 500;

  const messages = {
    400: err.message || "Invalid request data.",
    401: "Session expired. Please login again.",
    403: "You don't have permission.",
    404: "Requested data not found.",
    500: "Something went wrong. Please try again later."
  };

  res.status(status).json({
    success: false,
    message: messages[status] || messages[500],
    errors: err.errors || []
  });
};

module.exports = errorHandler;