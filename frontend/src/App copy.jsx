import React, { useState, useEffect, useRef } from 'react';

import { Bot, User, Book, Send, CornerDownLeft, X } from 'lucide-react';



// --- Helper Components (for cleaner code) ---



/**

 * A component to render a single message bubble with appropriate styling.

 */

const Message = ({ msg }) => {

  const isUser = msg.role === 'user';

  const isModel = msg.role === 'model';

  const isJournal = msg.role === 'journal';



  const getIcon = () => {

    if (isUser) return <User size={20} className="text-blue-400" />;

    if (isModel) return <Bot size={20} className="text-green-400" />;

    if (isJournal) return <Book size={20} className="text-yellow-400" />;

    return null;

  };



  const getAlignment = () => {

    if (isUser) return 'justify-end';

    return 'justify-start';

  };



  const getBubbleStyle = () => {

    if (isUser) return 'bg-blue-600 text-white';

    if (isModel) return 'bg-gray-700 text-gray-300';

    if (isJournal) return 'bg-gray-800 border border-yellow-500/50 text-gray-300';

    return '';

  };



  return (

    <div className={`flex items-start gap-3 my-4 ${getAlignment()}`}>

      {!isUser && <div className="p-2 bg-gray-900 rounded-full">{getIcon()}</div>}

      <div className="flex flex-col" style={{ alignItems: isUser ? 'flex-end' : 'flex-start' }}>

        <div className={`max-w-xl p-4 rounded-lg shadow-md ${getBubbleStyle()}`}>

          <p className="whitespace-pre-wrap">{msg.text}</p>

        </div>

        <p className="text-xs text-gray-500 mt-1 px-1">

          {new Date(msg.timestamp).toLocaleString()}

        </p>

      </div>

      {isUser && <div className="p-2 bg-gray-900 rounded-full">{getIcon()}</div>}

    </div>

  );

};





// --- Main App Component ---



export default function App() {

  // --- STATE MANAGEMENT ---

  const [messages, setMessages] = useState([]);

  const [inputValue, setInputValue] = useState('');

  const [isLoading, setIsLoading] = useState(false);

  const [isJournalMode, setIsJournalMode] = useState(false);

  const chatEndRef = useRef(null);



  const API_URL = '/api';



  // --- EFFECTS ---

  // Fetch initial journal entries and set up the initial greeting

  useEffect(() => {

    const fetchEntries = async () => {

      try {

        const response = await fetch(`${API_URL}/entries`);

        if (!response.ok) throw new Error('Failed to fetch entries.');

        const entries = await response.json();

        

        const formattedEntries = entries.map(entry => ({

          role: 'journal',

          text: entry.content,

          timestamp: new Date(entry.created_at),

          id: entry.id,

        }));



        const initialGreeting = {

          role: 'model',

          text: 'Hello! Write a journal entry by typing /journal, or send me a message to reflect on your thoughts.',

          timestamp: new Date(),

          id: 'greeting',

        };

        

        // Combine and sort all messages chronologically

        const allMessages = [...formattedEntries, initialGreeting].sort(

          (a, b) => a.timestamp - b.timestamp

        );



        setMessages(allMessages);



      } catch (error) {

        console.error("Error fetching entries:", error);

        setMessages([{

          role: 'model',

          text: 'Could not load journal entries. Please check the server connection.',

          timestamp: new Date(),

          id: 'error'

        }]);

      }

    };

    fetchEntries();

  }, []);



  // Scroll to the bottom of the chat on new messages

  useEffect(() => {

    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });

  }, [messages]);



  // Check for the /journal command

  useEffect(() => {

    if (inputValue.startsWith('/journal')) {

      setIsJournalMode(true);

    } else {

      setIsJournalMode(false);

    }

  }, [inputValue]);



  // --- HANDLER FUNCTIONS ---

  const handleSaveEntry = async () => {

    const content = inputValue.replace('/journal', '').trim();

    if (!content) return;



    setIsLoading(true);

    try {

      const response = await fetch(`${API_URL}/entries`, {

        method: 'POST',

        headers: { 'Content-Type': 'application/json' },

        body: JSON.stringify({ content }),

      });

      if (!response.ok) throw new Error('Failed to save entry.');

      

      const newEntry = await response.json();

      const formattedEntry = {

        role: 'journal',

        text: newEntry.content,

        timestamp: new Date(newEntry.created_at),

        id: newEntry.id,

      };



      setMessages(prev => [...prev, formattedEntry]);

      setInputValue('');

    } catch (error) {

      console.error("Error saving entry:", error);

    } finally {

      setIsLoading(false);

    }

  };



  const handleSendMessage = async () => {

    const userMessageText = inputValue.trim();

    if (!userMessageText || isLoading) return;



    const userMessage = {

      role: 'user',

      text: userMessageText,

      timestamp: new Date(),

      id: Date.now(),

    };

    

    setMessages(prev => [...prev, userMessage]);

    setInputValue('');

    setIsLoading(true);



    // Create context from the last 10 messages (journals or chats)

    const recentContext = messages.slice(-10).map(msg => 

      `[${msg.role} at ${msg.timestamp.toLocaleString()}]: ${msg.text}`

    ).join('\n');



    try {

      const response = await fetch(`${API_URL}/chat`, {

        method: 'POST',

        headers: { 'Content-Type': 'application/json' },

        body: JSON.stringify({

          message: userMessageText,

          context: recentContext,

        }),

      });

      if (!response.ok) throw new Error('API call failed.');



      const result = await response.json();

      let modelResponseText = "Sorry, I couldn't generate a response.";

      if (result.candidates && result.candidates[0]?.content.parts[0]?.text) {

        modelResponseText = result.candidates[0].content.parts[0].text;

      }

      

      const modelMessage = {

        role: 'model',

        text: modelResponseText,

        timestamp: new Date(),

        id: Date.now() + 1,

      };

      setMessages(prev => [...prev, modelMessage]);

    } catch (error) {

      console.error("Error calling chat API:", error);

    } finally {

      setIsLoading(false);

    }

  };



  const handleSubmit = () => {

    if (isJournalMode) {

      handleSaveEntry();

    } else {

      handleSendMessage();

    }

  };



  // --- RENDER ---

  return (

    <div className="bg-gray-900 text-gray-200 font-sans flex flex-col h-screen antialiased">

      <div className="p-4 border-b border-gray-700 flex items-center gap-3 bg-gray-800/50 shadow-md z-10">

        <Bot className="text-green-400" />

        <h1 className="text-xl font-bold">Second Brain</h1>

      </div>



      <div className="flex-grow p-4 overflow-y-auto">

        {messages.map((msg) => <Message key={msg.id} msg={msg} />)}

        {isLoading && (

          <div className="flex items-start gap-3 my-4 justify-start">

            <div className="p-2 bg-gray-900 rounded-full"><Bot size={20} className="text-green-400 animate-pulse" /></div>

            <div className="max-w-md p-3 rounded-lg bg-gray-700 text-gray-300">

              <div className="flex items-center gap-2">

                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>

                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce delay-75"></div>

                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce delay-150"></div>

              </div>

            </div>

          </div>

        )}

        <div ref={chatEndRef} />

      </div>



      <div className="p-4 bg-gray-900/50 border-t border-gray-700">

        <div className="relative">

          {isJournalMode ? (

            <textarea

              className="w-full h-32 p-3 bg-gray-700 rounded-md resize-none focus:outline-none focus:ring-2 focus:ring-yellow-500 transition"

              placeholder="Write your journal entry..."

              value={inputValue.replace('/journal', '')}

              onChange={(e) => setInputValue('/journal ' + e.target.value)}

              onKeyDown={(e) => {

                if (e.key === 'Enter' && e.metaKey) { // Cmd+Enter to submit

                  handleSubmit();

                }

                if (e.key === 'Escape') {

                  setInputValue('');

                }

              }}

              disabled={isLoading}

            />

          ) : (

            <input

              type="text"

              className="w-full bg-gray-700 rounded-full py-3 pl-4 pr-20 focus:outline-none focus:ring-2 focus:ring-green-500 transition"

              placeholder="Send a message, or type /journal..."

              value={inputValue}

              onChange={(e) => setInputValue(e.target.value)}

              onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}

              disabled={isLoading}

            />

          )}

          <button

            onClick={handleSubmit}

            className="absolute right-2 top-1/2 -translate-y-1/2 bg-green-600 hover:bg-green-700 text-white p-2 rounded-full transition duration-200 disabled:bg-green-800 disabled:cursor-not-allowed"

            disabled={isLoading || !inputValue.trim()}

          >

            <Send size={18} />

          </button>

        </div>

        {isJournalMode && (

          <p className="text-xs text-gray-500 mt-2 text-center">

            Press <kbd className="px-2 py-1 text-xs font-semibold text-gray-300 bg-gray-600 rounded-md">Cmd + Enter</kbd> to save entry, or <kbd className="px-2 py-1 text-xs font-semibold text-gray-300 bg-gray-600 rounded-md">Esc</kbd> to cancel.

          </p>

        )}

      </div>

    </div>

  );

}