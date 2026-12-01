const pwdRegex = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d@$!%*#?&]{8,}$/;
const usernameRegex = /^[A-Za-z0-9_]{3,20}$/;
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const matches = (regex, value) => typeof value === "string" && regex.test(value);

// Returns a message describing the first problem, or null if there is none
const findInputError = ({ username, password, email }) => {
  if (!matches(usernameRegex, username)) {
    return "Username must be 3-20 characters long and contain only letters, numbers, and underscores.";
  }
  if (!matches(pwdRegex, password)) {
    return "Password must be at least 8 characters long, and contain at least one letter and one number.";
  }
  if (!matches(emailRegex, email)) {
    return "Please enter a valid email address.";
  }
  return null;
};

// Turns a failed save into a message, or null if it is not the user's doing
const describeSaveError = (error) => {
  if (error.code === 11000) {
    return "Username or email already taken";
  }
  if (error.name === "ValidationError" || error.name === "CastError") {
    return "Please check the details you entered.";
  }
  return null;
};

module.exports = { findInputError, describeSaveError };
