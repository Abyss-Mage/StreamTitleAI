import { useEffect, useState } from 'react';
import { api } from './api';

export interface AIModel { id: string; name: string }

// The server decides which AI models can be used. The first one is the default.
export function useModels() {
  const [models, setModels] = useState<AIModel[]>([]);
  const [selectedModel, setSelectedModel] = useState('');
  useEffect(() => {
    api.get<AIModel[]>('/ai/models').then(({ data }) => {
      setModels(data);
      setSelectedModel(data[0].id);
    }).catch(console.error); // without a choice the server uses its default
  }, []);
  return { models, selectedModel, setSelectedModel };
}
