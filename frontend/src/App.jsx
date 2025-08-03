import React, { useState, useEffect, useRef } from 'react';
import { Bot, User, Book, Send, Tag, Loader2 } from 'lucide-react';

// --- Helper Components ---

const Message = ({ msg, onTagClick }) => {
  const isUser = msg.source === 'webapp';
  const isModel = msg.source === 'model' || msg.id === 'greeting';

  const getIcon = () => {
    if (isUser) return <User size={20} className="text-blue-400" />;
    if (isModel) return <Bot size={20} className="text-green-400" />;
    return <Book size={20} className="text-yellow-400" />;
  };

  return (
    <div className={`flex items-start gap-3 my-4 ${isUser ? 'justify-end' : 'justify-start'}`}>
      {!isUser && <div className="p-2 bg-gray-900 rounded-full flex-shrink-0">{getIcon()}</div>}
      <div className="flex flex-col max-w-2xl" style={{ alignItems: isUser ? 'flex-end' : 'flex-start' }}>
        <div className={`p-4 rounded-lg shadow-md ${isUser ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-300'}`}>
          <p className="whitespace-pre-wrap">{msg.content || '[Empty]'}</p>
        </div>
        <div className="flex items-center gap-2 mt-2 px-1">
          <p className="text-xs text-gray-500">{new Date(msg.created_at).toLocaleString()}</p>
          {msg.tags && msg.tags.map(tag => (
            <button key={tag} onClick={() => onTagClick(tag)} className="text-xs bg-gray-600 hover:bg-gray-500 text-gray-300 px-2 py-0.5 rounded-full transition">
              #{tag}
            </button>
          ))}
        </div>
      </div>
      {isUser && <div className="p-2 bg-gray-900 rounded-full flex-shrink-0">{getIcon()}</div>}
    </div>
  );
};

const TagSidebar = ({ tags, activeTag, onTagClick, onClearFilter }) => (
  <div className="w-64 bg-gray-800/50 border-r border-gray-700 flex flex-col p-4 flex-shrink-0 h-screen">
    <h2 className="text-lg font-bold mb-4 flex items-center gap-2"><Tag size={18} /> Tags</h2>
    <div className="flex-grow overflow-y-auto">
      {tags.map(tag => (
        <button 
          key={tag.id} 
          onClick={() => onTagClick(tag.name)}
          className={`w-full text-left p-2 rounded-md mb-1 transition ${activeTag === tag.name ? 'bg-blue-600 text-white' : 'hover:bg-gray-700'}`}
        >
          #{tag.name}
        </button>
      ))}
    </div>
    {activeTag && (
      <button onClick={onClearFilter} className="mt-4 text-sm text-center text-gray-400 hover:text-white transition">
        Clear Filter
      </button>
    )}
  </div>
);

// --- Main App Component ---

export default function App() {
  const [messages, setMessages] = useState([]);
  const [allTags, setAllTags] = useState([]);
  const [activeFilterTag, setActiveFilterTag] = useState(null);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const chatEndRef = useRef(null);

  const API_URL = '/api';

  const fetchMessages = async (tag = null) => {
    setIsLoading(true);
    try {
      const url = tag ? `${API_URL}/messages?tag=${tag}` : `${API_URL}/messages`;
      const response = await fetch(url);
      if (!response.ok) throw new Error('Failed to fetch messages.');
      const entries = await response.json();
      
      if (entries.length === 0 && !tag) {
        const initialGreeting = {
          source: 'model',
          content: 'Hello! Send a message to start our conversation. Use /tagname to add a tag.',
          created_at: new Date(),
          id: 'greeting',
          tags: []
        };
        setMessages([initialGreeting]);
      } else {
        entries.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        setMessages(entries);
      }

    } catch (error) {
      console.error("Error fetching messages:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchTags = async () => {
    try {
      const response = await fetch(`${API_URL}/tags`);
      if (!response.ok) throw new Error('Failed to fetch tags.');
      const data = await response.json();
      setAllTags(data);
    } catch (error) {
      console.error("Error fetching tags:", error);
    }
  };

  useEffect(() => {
    fetchMessages(activeFilterTag);
  }, [activeFilterTag]);

  useEffect(() => {
    fetchTags();
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async () => {
    let content = inputValue.trim();
    const tagsToApply = new Set();

    const tagMatch = content.match(/^\/(\w+)\s*/);
    if (tagMatch) {
      tagsToApply.add(tagMatch[1]);
      content = content.substring(tagMatch[0].length).trim();
    }

    if (activeFilterTag) {
      tagsToApply.add(activeFilterTag);
    }

    if (!content) return;

    setIsLoading(true);
    setInputValue('');

    const finalTags = Array.from(tagsToApply);

    let savedUserMessage;
    try {
      const saveResponse = await fetch(`${API_URL}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, tags: finalTags }),
      });
      if (!saveResponse.ok) throw new Error('Failed to save entry.');
      savedUserMessage = await saveResponse.json();
      
      const newMessages = [...messages.filter(m => m.id !== 'greeting'), savedUserMessage];
      setMessages(newMessages);
      
      // FIX: Use .toString() for an explicit timestamp with timezone info
      const recentContext = newMessages.slice(-10).map(msg => 
        `[${msg.source === 'webapp' ? 'user' : 'model'} at ${new Date(msg.created_at).toString()}]: ${msg.content}`
      ).join('\n');

      console.log("--- LLM Context ---", recentContext);

      const chatResponse = await fetch(`${API_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: content, context: recentContext, tags: finalTags }),
      });
      if (!chatResponse.ok) throw new Error('AI API call failed.');

      const savedModelMessage = await chatResponse.json();
      setMessages(prev => [...prev, savedModelMessage]);
      
      await fetchTags();

    } catch (error) {
      console.error("Error in handleSendMessage:", error);
    } finally {
      setIsLoading(false);
    }
  };


  return (
    <div className="bg-gray-900 text-gray-200 font-sans flex h-screen w-screen antialiased overflow-hidden">
      <TagSidebar tags={allTags} activeTag={activeFilterTag} onTagClick={setActiveFilterTag} onClearFilter={() => setActiveFilterTag(null)} />
      
      <div className="flex flex-col flex-1 min-w-0">
        <div className="p-4 border-b border-gray-700 flex items-center gap-3 bg-gray-800/50 shadow-md z-10 flex-shrink-0">
          <Bot className="text-green-400" />
          <h1 className="text-xl font-bold">Second Brain</h1>
        </div>

        <div className="flex-grow p-4 overflow-y-auto">
          {messages.map((msg) => <Message key={msg.id} msg={msg} onTagClick={setActiveFilterTag} />)}
          {isLoading && (
            <div className="flex items-start gap-3 my-4 justify-start">
              <div className="p-2 bg-gray-900 rounded-full"><Bot size={20} className="text-green-400 animate-pulse" /></div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <div className="p-4 bg-gray-900/50 border-t border-gray-700 flex-shrink-0">
          <div className="relative">
            <textarea
              className="w-full h-24 p-3 pr-20 bg-gray-700 rounded-md resize-none focus:outline-none focus:ring-2 focus:ring-green-500 transition"
              placeholder="Send a message or type /tagname..."
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              disabled={isLoading}
            />
            <button
              onClick={handleSendMessage}
              className="absolute right-2 top-2 bg-green-600 hover:bg-green-700 text-white p-2 rounded-full transition duration-200 disabled:bg-green-800 disabled:cursor-not-allowed"
              disabled={isLoading || !inputValue.trim()}
            >
              <Send size={18} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
