import axios from 'axios';

const API_BASE = process.env.REACT_APP_API_BASE || 'http://localhost:3000';

// User types (these should match API but might be outdated)
export interface User {
  id: number;
  email: string;
  firstName: string;  // This field was renamed to fullName in v2
  lastName: string;   // This field was removed in v2
  age: number;
  isActive: boolean;
  createdAt: string;
}

export interface CreateUserRequest {
  email: string;
  firstName: string;  // This field was renamed to fullName in v2
  lastName: string;   // This field was removed in v2
  age?: number;
}

export interface UserProfile {
  userId: number;     // This changed to string in v2
  bio: string;
  avatarUrl?: string;
  website?: string;
  location?: string;
  // Missing new required field: preferences
}

class UserService {
  // GET /api/users
  async getUsers(): Promise<User[]> {
    const response = await axios.get(`${API_BASE}/api/users`);
    return response.data;
  }

  // POST /api/users
  async createUser(userData: CreateUserRequest): Promise<User> {
    const response = await axios.post(`${API_BASE}/api/users`, userData);
    
    // Client expects these fields that may no longer exist
    const { id, email, firstName, lastName, age, isActive, createdAt } = response.data;
    
    return {
      id,
      email,
      firstName,
      lastName,
      age,
      isActive,
      createdAt
    };
  }

  // GET /api/users/:id
  async getUserById(userId: number): Promise<User | null> {
    try {
      const response = await axios.get(`${API_BASE}/api/users/${userId}`);
      
      // Using removed fields that will cause compatibility issues
      const user = response.data;
      console.log('User first name:', user.firstName); // Field removed in v2
      console.log('User last name:', user.lastName);   // Field removed in v2
      
      return user;
    } catch (error) {
      if (error.response?.status === 404) {
        return null;
      }
      throw error;
    }
  }

  // PUT /api/users/:id
  async updateUser(userId: number, updates: Partial<CreateUserRequest>): Promise<User> {
    const response = await axios.put(`${API_BASE}/api/users/${userId}`, updates);
    return response.data;
  }

  // DELETE /api/users/:id
  async deleteUser(userId: number): Promise<void> {
    await axios.delete(`${API_BASE}/api/users/${userId}`);
  }

  // GET /api/users/:id/profile
  async getUserProfile(userId: number): Promise<UserProfile> {
    const response = await axios.get(`${API_BASE}/api/users/${userId}/profile`);
    
    // Destructuring fields that might not exist anymore
    const { userId: id, bio, avatarUrl, website, location } = response.data;
    
    return {
      userId: id,
      bio,
      avatarUrl,
      website,
      location
    };
  }

  // Method using fetch instead of axios
  async fetchUserData(userId: number) {
    const response = await fetch(`${API_BASE}/api/users/${userId}`);
    const data = await response.json();
    
    // Using potentially removed fields
    return {
      name: `${data.firstName} ${data.lastName}`, // These fields don't exist in v2
      email: data.email,
      age: data.age
    };
  }

  // Method with hard-coded endpoint that changed
  async getLegacyUserData(userId: number) {
    // This endpoint path changed from /api/users to /api/v2/users in v2
    const response = await fetch(`/api/users/${userId}`);
    return response.json();
  }
}

export default new UserService();