import React, { useState, useEffect } from 'react';

// React Native API client with compatibility issues

const API_URL = 'https://api.myapp.com';

interface UserData {
  id: number;
  email: string;
  firstName: string;  // Removed field in v2
  lastName: string;   // Removed field in v2
  isActive: boolean;
}

export const UserProfileComponent: React.FC<{ userId: number }> = ({ userId }) => {
  const [user, setUser] = useState<UserData | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadUserData();
  }, [userId]);

  const loadUserData = async () => {
    try {
      setLoading(true);
      
      // Fetch user basic info - using old API path
      const userResponse = await fetch(`${API_URL}/api/users/${userId}`);
      const userData = await userResponse.json();
      
      // Using fields that don't exist in v2 API
      const { id, email, firstName, lastName, isActive } = userData;
      setUser({ id, email, firstName, lastName, isActive });
      
      // Fetch user profile - path will change in v2
      const profileResponse = await fetch(`${API_URL}/api/users/${userId}/profile`);
      const profileData = await profileResponse.json();
      
      // Using field that changed type from number to string
      console.log('Profile user ID:', profileData.userId); // Type changed in v2
      setProfile(profileData);
      
    } catch (error) {
      console.error('Failed to load user data:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateUser = async (updates: Partial<UserData>) => {
    try {
      // PUT request using removed fields
      const response = await fetch(`${API_URL}/api/users/${userId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          firstName: updates.firstName, // Field removed in v2
          lastName: updates.lastName,   // Field removed in v2
          email: updates.email,
          isActive: updates.isActive
        })
      });
      
      const updatedUser = await response.json();
      setUser(updatedUser);
    } catch (error) {
      console.error('Failed to update user:', error);
    }
  };

  const createNewUser = async (email: string, firstName: string, lastName: string) => {
    try {
      // POST request with old field structure
      const response = await fetch(`${API_URL}/api/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          firstName,  // This should be fullName in v2
          lastName,   // This field doesn't exist in v2
          // Missing required field: username (new in v2)
        })
      });
      
      if (response.ok) {
        const newUser = await response.json();
        return newUser;
      } else {
        throw new Error('Failed to create user');
      }
    } catch (error) {
      console.error('Error creating user:', error);
      throw error;
    }
  };

  if (loading) {
    return <div>Loading user data...</div>;
  }

  if (!user) {
    return <div>User not found</div>;
  }

  return (
    <div>
      <h2>User Profile</h2>
      <div>
        {/* Using removed fields */}
        <p>Name: {user.firstName} {user.lastName}</p>
        <p>Email: {user.email}</p>
        <p>Status: {user.isActive ? 'Active' : 'Inactive'}</p>
      </div>
      
      {profile && (
        <div>
          <h3>Profile Details</h3>
          <p>Bio: {profile.bio}</p>
          <p>Location: {profile.location}</p>
          {/* Missing handling for new required field: preferences */}
        </div>
      )}
      
      <button onClick={() => updateUser({ firstName: 'Updated' })}>
        Update User
      </button>
    </div>
  );
};

// HTTP client using different pattern
export class HttpClient {
  private baseUrl: string;
  
  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  // Using ky-like pattern
  async get(endpoint: string) {
    return fetch(`${this.baseUrl}${endpoint}`).then(res => res.json());
  }

  async post(endpoint: string, data: any) {
    return fetch(`${this.baseUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }).then(res => res.json());
  }
}

const api = new HttpClient('https://api.myapp.com');

// Usage that will break with API changes
export const fetchAllUsers = () => api.get('/api/users');
export const fetchUser = (id: number) => api.get(`/api/users/${id}`);
export const createUser = (data: any) => api.post('/api/users', data);